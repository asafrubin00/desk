import 'server-only';

// The portfolio: the money record (ledger), what we know about each holding, and the
// dashboard built from them.
//
// Everything is in the account's own currency (Trading 212 reports in it). Holdings priced
// in another currency are converted at the European Central Bank's daily rates, so the
// performance history and the live figures agree.

import { BOOK, DEFAULT_RULES, type BookRules, type HoldingMeta, type HoldingNotes, type LedgerEntry } from '../books/types';
import type { FitContext } from '../assessment';
import { benchmarkPath, summarise, timeWeighted, valueSeries, type BookSummary, type PriceSeries } from '../calc/book';
import type { Series } from '../calc/backtest';
import { COUNTRY_INFO, countryOf } from '../ticker';
import { audit, cacheGet, cachePrefetch, cacheSet, q } from './db';
import { ensureDemoSeed } from './demo';
import { perUsdHistory } from './history';
import { getAnalysts, getListingQuote, getLongSeries, getMany, getSp500, historyFrom, isOutOfDate, staleLines, type AnalystView } from './market';
import type { User } from './session';
import { ACCOUNT, getInstruments, getSnapshot, getSyncState, type AccountSnapshot, type SyncState } from './t212';

const today = () => new Date().toISOString().slice(0, 10);

// ---------------- ledger ----------------

interface LedgerRow {
  id: string; date: string | Date; account: string; kind: LedgerEntry['kind']; ticker: string | null; qty: number | null;
  price: number | null; currency: string | null; amount: number; note: string | null; created_by: string; created_at: string | Date;
  ext_id?: string | null;
}

function toEntry(r: LedgerRow): LedgerEntry {
  const d = r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date).slice(0, 10);
  return {
    id: r.id, date: d, account: r.account, kind: r.kind, ticker: r.ticker, qty: r.qty === null ? null : Number(r.qty), price: r.price === null ? null : Number(r.price),
    currency: r.currency, amount: Number(r.amount), note: r.note, createdBy: r.created_by, createdAt: new Date(r.created_at).toISOString(), extId: r.ext_id ?? null,
  };
}

export async function listEntries(): Promise<LedgerEntry[]> {
  await ensureDemoSeed(); // the demo's sample portfolio, the first time
  const rows = await q<LedgerRow>(`SELECT * FROM ledger WHERE book = $1 AND deleted_at IS NULL ORDER BY date, created_at`, [BOOK]);
  return rows.map(toEntry);
}

/** A line added by hand, for something the broker sync doesn't cover. */
export async function addEntry(e: Omit<LedgerEntry, 'id'>, user: User): Promise<string> {
  const id = crypto.randomUUID();
  await q(
    `INSERT INTO ledger (id, book, date, account, kind, ticker, qty, price, currency, amount, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, BOOK, e.date, e.account, e.kind, e.ticker ?? null, e.qty ?? null, e.price ?? null, e.currency ?? null, e.amount, e.note ?? null, user.email],
  );
  await audit(user.email, 'ledger.add', null, { id, ...e });
  return id;
}

export async function removeEntry(id: string, user: User) {
  await q(`UPDATE ledger SET deleted_at = now(), deleted_by = $3 WHERE id = $1 AND book = $2 AND deleted_at IS NULL`, [id, BOOK, user.email]);
  await audit(user.email, 'ledger.remove', null, { id });
}

// ---------------- settings: notes on holdings, and the rules ----------------

async function setting<T>(key: string): Promise<T | null> {
  const rows = await q<{ value: T }>('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

async function saveSetting(key: string, value: unknown, user: User) {
  await q(
    `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [key, JSON.stringify(value), user.email],
  );
}

export async function getRules(): Promise<BookRules> {
  return { ...DEFAULT_RULES, ...((await setting<Partial<BookRules>>('book:rules')) ?? {}) };
}

export async function saveRules(r: BookRules, user: User) {
  await saveSetting('book:rules', r, user);
  await audit(user.email, 'book.rules', null, r);
}

export async function getNotes(): Promise<Record<string, Partial<HoldingNotes>>> {
  return (await setting<Record<string, Partial<HoldingNotes>>>('book:notes')) ?? {};
}

export async function saveNotes(ticker: string, notes: HoldingNotes, user: User) {
  const all = await getNotes();
  all[ticker] = notes;
  await saveSetting('book:notes', all, user);
  await audit(user.email, 'book.notes', null, { ticker, ...notes });
}

const FUND = /\b(ETF|UCITS|Fund|Index|iShares|Vanguard|SPDR|Invesco|Xtrackers|Amundi|WisdomTree|Trust)\b/i;

/** Everything we know about each ticker in the record: names from the broker, notes from us. */
export async function holdingMeta(tickers: string[]): Promise<Record<string, HoldingMeta>> {
  const [instruments, notes] = await Promise.all([getInstruments(), getNotes()]);
  const out: Record<string, HoldingMeta> = {};
  for (const t of tickers) {
    const i = instruments[t];
    const n = notes[t] ?? {};
    const name = i?.name ?? t;
    const fund = i?.type ? i.type === 'ETF' : FUND.test(name);
    const home = countryOf(t);
    out[t] = {
      ticker: t,
      name,
      what: '',
      account: ACCOUNT,
      bucket: n.bucket ?? 'core',
      target: n.target ?? 0,
      why: n.why ?? '',
      trigger: n.trigger ?? '',
      watch: n.watch ?? '',
      plan: n.plan ?? '',
      nasdaq: home ? null : fund ? 'etf' : 'stocks',
      currency: i?.currency ?? (home ? COUNTRY_INFO[home]?.[1] : 'USD'),
      reports: !fund,
    };
  }
  return out;
}

// ---------------- currency ----------------

/** Units of the account currency per one unit of `ccy`, by day. GBX (pence) is a hundredth of a pound. */
async function rateSeries(ccy: string, base: string): Promise<Series | null> {
  const minor = ccy === 'GBX' || ccy === 'GBp' ? 100 : ccy === 'ZAC' ? 100 : 1;
  const major = ccy === 'GBX' || ccy === 'GBp' ? 'GBP' : ccy === 'ZAC' ? 'ZAR' : ccy;
  if (major === base) return { dates: ['1900-01-01'], v: [1 / minor] };
  const [b, c] = await Promise.all([base === 'USD' ? null : perUsdHistory(base), major === 'USD' ? null : perUsdHistory(major)]);
  if ((base !== 'USD' && !b?.dates.length) || (major !== 'USD' && !c?.dates.length)) return null;
  const dates = [...new Set([...(b?.dates ?? []), ...(c?.dates ?? [])])].sort();
  const at = (s: Series | null, d: string) => {
    if (!s) return 1;
    let lo = 0;
    let hi = s.dates.length - 1;
    if (d < s.dates[0]) return s.v[0];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (s.dates[mid] <= d) lo = mid;
      else hi = mid - 1;
    }
    return s.v[lo];
  };
  return { dates, v: dates.map((d) => at(b, d) / at(c, d) / minor) };
}

/** A price series in the account currency. Both series are in date order. */
function convert(s: PriceSeries, rate: Series): PriceSeries {
  const last = rate.v.at(-1)!;
  let i = 0;
  return {
    ...s,
    points: s.points.map((p) => {
      while (i + 1 < rate.dates.length && rate.dates[i + 1] <= p.date) i++;
      return { date: p.date, close: p.close * rate.v[i] };
    }),
    last: s.last === null ? null : s.last * last,
    prevClose: s.prevClose === null ? null : s.prevClose * last,
  };
}

/** The currency a home-listed ticker's price feed quotes in, cached for a week. One symbol can have
 *  lines in several currencies (WDEF-GB: the feed has the EUR line, Trading 212 holds the USD one). */
async function feedCurrency(ticker: string): Promise<string | null> {
  const key = `book:feedccy:${ticker}`;
  const hit = await cacheGet<string | null>(key, 7 * 864e5).catch(() => null);
  if (hit) return hit.value;
  const ccy = await getListingQuote(ticker).then((l) => l.currency).catch(() => undefined);
  if (ccy === undefined) return null;
  await cacheSet(key, ccy).catch(() => {});
  return ccy;
}

const family = (c: string) => (c === 'GBX' || c === 'GBp' ? 'GBP' : c === 'ZAC' ? 'ZAR' : c);

/** Puts a series on the same quote unit as the broker (some sources quote London in pounds, others in pence). */
function sameUnit(s: PriceSeries, brokerPrice: number | null): PriceSeries {
  if (!brokerPrice || !s.last) return s;
  const r = brokerPrice / s.last;
  const k = r > 50 && r < 200 ? 100 : r > 0.005 && r < 0.02 ? 0.01 : 1;
  if (k === 1) return s;
  return { ...s, points: s.points.map((p) => ({ ...p, close: p.close * k })), last: s.last * k, prevClose: s.prevClose === null ? null : s.prevClose * k };
}

/** The prices a holding was bought and sold at, in the account currency, on today's share basis. */
function tradePrices(entries: LedgerEntry[], ticker: string, currency: string): { date: string; close: number }[] {
  const mine = entries.filter((e) => e.ticker === ticker);
  const splitAfter = (d: string) => mine.filter((e) => e.kind === 'split' && e.date > d).reduce((f, e) => f * (e.qty || 1), 1);
  const out: { date: string; close: number }[] = [];
  for (const e of mine) {
    if ((e.kind !== 'buy' && e.kind !== 'sell') || !e.price || (e.currency ?? currency) !== currency) continue;
    const p = e.price / splitAfter(e.date);
    if (out.at(-1)?.date === e.date) out[out.length - 1] = { date: e.date, close: p };
    else out.push({ date: e.date, close: p });
  }
  return out;
}

// ---------------- dashboard ----------------

export interface EarningsView {
  date: string;
  confirmed: boolean;
  time: string | null;
}

export interface HoldingView extends HoldingMeta {
  qty: number;
  cost: number;
  avgCost: number;
  price: number | null;
  value: number | null;
  gain: number | null;
  gainPct: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  dividends: number;
  fees: number;
  firstBought: string | null;
  weight: number | null; // share of whole portfolio
  gap: number | null; // weight - target
  alerts: { kind: 'drop' | 'trim' | 'stale'; text: string }[];
  earnings: EarningsView | null;
  analyst: AnalystView | null;
  priceSource: string;
  priceError: string | null;
  lastAt: string | null;
  /** Latest price in the currency it trades in, for comparing with analysts' targets. */
  nativePrice: number | null;
}

export interface PerfWindow {
  id: string;
  label: string;
  from: string;
  portfolio: number | null;
  sp500: number | null;
}

export interface BookDashboard {
  asOf: string;
  currency: string;
  summary: Omit<BookSummary, 'positions'>;
  holdings: HoldingView[];
  buckets: { id: 'core' | 'opportunistic'; label: string; value: number; target: number; share: number }[];
  cashShare: number;
  rules: BookRules;
  perf: PerfWindow[];
  chart: { date: string; portfolio: number; sp500: number | null }[];
  startDate: string | null;
  valueHistory: { date: string; value: number }[];
  dataProblems: string[];
  entries: LedgerEntry[];
  sync: SyncState;
  /** Where the record and the broker's own figures disagree. */
  reconcile: string[];
  syncedAt: string | null;
}

export async function earningsFor(tickers: string[]): Promise<Record<string, EarningsView | null>> {
  const [views, overrides] = await Promise.all([
    getAnalysts(tickers),
    q<{ ticker: string; earnings_override: string | Date | null }>(`SELECT ticker, earnings_override FROM companies WHERE earnings_override IS NOT NULL`),
  ]);
  const ov = new Map(overrides.map((o) => [o.ticker, new Date(o.earnings_override as string).toISOString().slice(0, 10)]));
  const out: Record<string, EarningsView | null> = {};
  for (const t of tickers) {
    const v = views[t];
    if (ov.has(t)) out[t] = { date: ov.get(t)!, confirmed: true, time: v?.earningsDate === ov.get(t) ? v?.earningsTime ?? null : null };
    else if (v?.earningsDate && v.earningsDate >= today()) out[t] = { date: v.earningsDate, confirmed: v.earningsConfirmed, time: v.earningsTime };
    else out[t] = null;
  }
  return out;
}

function shiftDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

/** Prices for everything ever held, in the account currency, from just before the first trade. */
export async function bookPrices(entries: LedgerEntry[], meta: Record<string, HoldingMeta>, snap: AccountSnapshot | null, currency: string) {
  const tickers = Object.keys(meta);
  const first = entries[0]?.date ?? today();
  const from = [historyFrom(), shiftDays(first, -10)].sort()[0];
  await cachePrefetch(tickers.flatMap((t) => [`mkt:v2:${t}:${from}`, `analyst:v1:${t}`]));
  const raw = await getMany(tickers.map((t) => ({ ticker: t, yahoo: meta[t].yahoo, nasdaq: meta[t].nasdaq ?? null })), from);
  const ccys = [...new Set(tickers.map((t) => meta[t].currency ?? 'USD'))];
  const rates = new Map(await Promise.all(ccys.map(async (c) => [c, await rateSeries(c, currency)] as const)));
  const prices: Record<string, PriceSeries> = {};
  const native: Record<string, PriceSeries> = {};
  const problems: string[] = [];
  for (const t of tickers) {
    const pos = snap?.positions.find((p) => p.ticker === t);
    let s = raw[t];
    // Feed quotes another currency line than the broker holds: restate it in the broker's currency.
    const heldCcy = meta[t].currency ?? 'USD';
    const feedCcy = countryOf(t) && s.points.length ? await feedCurrency(t) : null;
    if (feedCcy && family(feedCcy) !== family(heldCcy)) {
      const r = await rateSeries(feedCcy, family(heldCcy));
      if (r) s = convert(s, r);
    }
    s = sameUnit(s, pos?.price ?? null);
    const trades = tradePrices(entries, t, currency);
    // No price feed for it: fall back to the broker's latest price, so today's value is still right.
    if (!s.points.length && pos?.price) {
      s = { symbol: t, points: [{ date: today(), close: pos.price }], last: pos.price, lastAt: snap!.syncedAt, prevClose: null, source: 'Trading 212', error: s.error };
      problems.push(`${meta[t].name} (${t}): no price history, so its past values are missing from the chart; today’s value is Trading 212’s price.`);
    }
    native[t] = s;
    const rate = rates.get(meta[t].currency ?? 'USD');
    if (!rate) {
      problems.push(`${meta[t].name} (${t}): no exchange rate for ${meta[t].currency}, so it is left out of the totals.`);
      prices[t] = { ...s, points: [], last: null, prevClose: null };
      continue;
    }
    const conv = convert(s, rate);
    // Where the feed has no history (an old or changed symbol, a delisted share, or a source that
    // only goes back a year), fill the gap with the prices actually paid and received, so the
    // portfolio's past value doesn't drop to zero.
    const startAt = conv.points[0]?.date ?? '9999-12-31';
    const early = trades.filter((p) => p.date < startAt);
    if (early.length) {
      prices[t] = { ...conv, points: [...early, ...conv.points], last: conv.last ?? early.at(-1)!.close };
      if (!conv.points.length && pos) problems.push(`${meta[t].name} (${t}): no price history; past values use the prices it was traded at.`);
    } else prices[t] = conv;
  }
  return { prices, raw, native, problems, from };
}

/** Fetches any older prices the portfolio's history still lacks, so its pages never have to. Run by the hourly sync. */
export async function warmHistory(): Promise<void> {
  const entries = await listEntries();
  if (!entries.length) return;
  const from = [historyFrom(), shiftDays(entries[0].date, -10)].sort()[0];
  const meta = await holdingMeta([...new Set(entries.filter((e) => e.ticker).map((e) => e.ticker!))]);
  await Promise.all([
    getLongSeries({ ticker: '^GSPC', yahoo: '^GSPC', nasdaq: null, cnbc: '.SPX' }, from),
    getLongSeries({ ticker: 'SPY', yahoo: 'SPY', nasdaq: 'etf' }, from),
    ...Object.entries(meta).map(([ticker, m]) => getLongSeries({ ticker, yahoo: m.yahoo, nasdaq: m.nasdaq ?? null }, from)),
  ]);
}

export async function bookDashboard(): Promise<BookDashboard> {
  const [entries, snap, sync, rules] = await Promise.all([listEntries(), getSnapshot(), getSyncState(), getRules()]);
  const currency = snap?.currency ?? process.env.BOOK_CURRENCY ?? 'GBP';
  const tickers = [...new Set(entries.filter((e) => e.ticker).map((e) => e.ticker!))];
  const meta = await holdingMeta(tickers);
  const reporting = tickers.filter((t) => meta[t].reports && !countryOf(t));
  const [{ prices, raw, native, problems, from }, sp, usdRate, analysts, earnings] = await Promise.all([
    bookPrices(entries, meta, snap, currency),
    getSp500(entries[0] ? [historyFrom(), shiftDays(entries[0].date, -10)].sort()[0] : historyFrom()),
    rateSeries('USD', currency),
    getAnalysts(reporting),
    earningsFor(reporting),
  ]);
  const s = summarise(entries, prices, () => ACCOUNT, currency);
  const total = s.value;

  const holdings: HoldingView[] = s.positions.map((p) => {
    const m = meta[p.ticker];
    const weight = p.value !== null && total > 0 ? p.value / total : null;
    const alerts: HoldingView['alerts'] = [];
    if (p.price !== null && p.price < p.avgCost * (1 - rules.dropAlert))
      alerts.push({ kind: 'drop', text: `More than ${Math.round(rules.dropAlert * 100)}% below cost. Check against the sell trigger.` });
    if (weight !== null && m.target > 0 && weight > m.target * rules.trimAt)
      alerts.push({ kind: 'trim', text: `At ${(weight / m.target).toFixed(1)}x target weight. Think about trimming.` });
    const pe = raw[p.ticker];
    if (pe && pe.points.length && isOutOfDate(pe)) alerts.push({ kind: 'stale', text: `Price out of date: last available is from ${pe.points.at(-1)?.date ?? 'never'}.` });
    return {
      ...m,
      ...p,
      weight,
      gap: weight === null || !m.target ? null : weight - m.target,
      alerts,
      earnings: earnings[p.ticker] ?? null,
      analyst: analysts[p.ticker] ?? null,
      priceSource: prices[p.ticker]?.source ?? 'none',
      priceError: prices[p.ticker]?.error ?? null,
      lastAt: prices[p.ticker]?.lastAt ?? null,
      nativePrice: native[p.ticker]?.last ?? null,
    };
  });
  holdings.sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

  const bucketValue = (b: 'core' | 'opportunistic') => holdings.filter((h) => h.bucket === b).reduce((a, h) => a + (h.value ?? 0), 0);
  const buckets = (['core', 'opportunistic'] as const).map((id) => ({
    id,
    label: id === 'core' ? 'Core' : 'Opportunistic',
    value: bucketValue(id),
    target: holdings.filter((h) => h.bucket === id).reduce((a, h) => a + h.target, 0),
    share: total > 0 ? bucketValue(id) / total : 0,
  }));

  // The S&P 500 in the account currency, so the comparison is like for like.
  const spLocal = usdRate ? convert(sp, usdRate) : sp;
  const end = today();
  const startDate = entries.find((e) => e.kind === 'buy')?.date ?? null;
  const firstMoney = entries[0]?.date ?? null;
  const series = valueSeries(entries, prices, end);
  const windows: { id: string; label: string; from: string }[] = [];
  if (startDate) windows.push({ id: 'start', label: `Since first trade (${fmtDay(startDate)})`, from: startDate });
  windows.push(
    { id: 'ytd', label: 'This year', from: `${end.slice(0, 4)}-01-01` },
    { id: 'month', label: 'Last month', from: shiftDays(end, -30) },
    { id: 'week', label: 'Last week', from: shiftDays(end, -7) },
  );
  const perf = windows.map((w) => {
    const f = firstMoney && w.from < firstMoney ? firstMoney : w.from;
    return { ...w, portfolio: timeWeighted(series, f, end).ret, sp500: benchmarkPath(spLocal, f, end).ret };
  });
  const tw = firstMoney ? timeWeighted(series, firstMoney, end).path : [];
  const bp = firstMoney ? benchmarkPath(spLocal, firstMoney, end).path : [];
  const bmap = new Map(bp.map((p) => [p.date, p.ret]));
  let lastB: number | null = null;
  const chart = tw.map((p) => {
    if (bmap.has(p.date)) lastB = bmap.get(p.date)!;
    return { date: p.date, portfolio: p.ret, sp500: lastB };
  });

  const dataProblems = staleLines(
    holdings.filter((h) => raw[h.ticker]?.points.length).map((h) => ({ ...raw[h.ticker], symbol: `${h.name} (${h.ticker})` })),
  )
    .concat(staleLines([sp], () => 'S&P 500 benchmark'))
    .concat(problems.filter((p) => holdings.some((h) => p.includes(`(${h.ticker})`))));
  void from;

  // Check the record against the broker's own figures.
  const reconcile: string[] = [];
  if (snap) {
    const money = (n: number) => `${currency} ${n.toLocaleString('en-GB', { maximumFractionDigits: 2 })}`;
    if (snap.cash !== null && Math.abs(snap.cash - s.cash) > Math.max(1, Math.abs(snap.cash) * 0.002))
      reconcile.push(`Cash on the Desk is ${money(s.cash)}; Trading 212 says ${money(snap.cash)}.`);
    for (const p of snap.positions) {
      const h = holdings.find((x) => x.ticker === p.ticker);
      if (!h || Math.abs(h.qty - p.qty) > 1e-6) reconcile.push(`${p.name}: ${h ? h.qty : 0} shares on the Desk, ${p.qty} at Trading 212.`);
    }
    for (const h of holdings) if (!snap.positions.some((p) => p.ticker === h.ticker)) reconcile.push(`${h.name}: ${h.qty} shares on the Desk, none at Trading 212.`);
  }

  const { positions: _omit, ...summary } = s;
  void _omit;
  return {
    asOf: new Date().toISOString(),
    currency,
    summary,
    holdings,
    buckets,
    cashShare: total > 0 ? s.cash / total : 0,
    rules,
    perf,
    chart,
    startDate,
    valueHistory: series.map((p) => ({ date: p.date, value: p.value })),
    dataProblems,
    entries: entries.slice().reverse(),
    sync,
    reconcile,
    syncedAt: snap?.syncedAt ?? null,
  };
}

/** Live figures for sizing an assessment. Null when prices are unavailable. */
export async function fitContext(): Promise<FitContext | null> {
  try {
    const d = await bookDashboard();
    return {
      asOf: d.asOf,
      currency: d.currency,
      total: d.summary.value,
      cash: d.summary.cash,
      holdings: d.holdings.map((h) => ({ ticker: h.ticker, value: h.value ?? 0 })),
      rules: { maxSingle: d.rules.maxSingle, minTrade: d.rules.minTrade, cashFloor: d.rules.cashFloor },
    };
  } catch (e) {
    console.error('fitContext', e);
    return null;
  }
}
