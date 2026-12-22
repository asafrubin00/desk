import 'server-only';
import { after } from 'next/server';

// Live market data for the dashboards: daily price history, the latest price, FX,
// and analyst views / earnings dates.
//
// Providers (all free, keyless and UNOFFICIAL - fine for an internal tool, not for
// redistribution; prices are typically ~15 minutes delayed in market hours), tried in
// this order:
//   1. Nasdaq.com API - US exchange listings. Also analyst ratings, price targets and
//      earnings dates.
//   2. CNBC quote and chart feeds - US over-the-counter ADRs (BAESY, SBGSY), foreign
//      listings (GALD-CH) and indices (.SPX).
//   3. Yahoo Finance chart API - any listing worldwide. Last, because Yahoo refuses most
//      requests from cloud servers, including ours on Google Cloud.
// Currencies come from Frankfurter (European Central Bank reference rates).
//
// Every result is cached in the database. A page load reuses data younger than the
// refresh interval; if a provider fails we show the last good data with its age
// rather than a blank.

import { cacheGet, cacheSet } from './db';
import { fetchWithRetry } from './http';
import type { PricePoint, PriceSeries } from '../calc/book';
import { tvQuote } from './tradingview';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
/** Nasdaq either answers within a second or two or stalls until the timeout, so don't wait long or retry. */
const NASDAQ_TIMEOUT_MS = 6_000;
const NASDAQ_HEADERS = { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };

export interface Instrument {
  ticker: string;
  yahoo?: string;
  nasdaq?: 'stocks' | 'etf' | 'index' | null;
  /** CNBC symbol, when it can't be worked out from the ticker or Yahoo symbol. */
  cnbc?: string;
}

// Yahoo exchange suffix -> CNBC country suffix.
const CNBC_SUFFIX: Record<string, string> = {
  SW: 'CH', L: 'GB', AS: 'NL', PA: 'FR', DE: 'DE', MI: 'IT', MC: 'ES', TO: 'CA', HK: 'HK', JO: 'ZA', ST: 'SE', CO: 'DK', OL: 'NO', AX: 'AU', T: 'JP',
  // Further markets Yahoo prices (and the Desk's country suffix for each).
  SA: 'BR', MX: 'MX', BA: 'AR', SN: 'CL', NS: 'IN', KS: 'KR', TW: 'TW', SI: 'SG', NZ: 'NZ', TA: 'IL', WA: 'PL', IS: 'TR', SR: 'SA', JK: 'ID', BK: 'TH', KL: 'MY', SS: 'CN', VI: 'AT', BR: 'BE', LS: 'PT', IR: 'IE', HE: 'FI',
};

export function cnbcSymbol(inst: Instrument): string {
  if (inst.cnbc) return inst.cnbc;
  const m = inst.yahoo?.match(/^(.+)\.([A-Z]{1,2})$/);
  if (m && CNBC_SUFFIX[m[2]]) return `${m[1]}-${CNBC_SUFFIX[m[2]]}`;
  // CNBC drops Hong Kong's leading zeros: Tencent is 700-HK.
  return inst.ticker.replace(/^0+(?=\d+-HK$)/, '');
}

/** Yahoo Finance symbol for a ticker or CNBC symbol: BRK.B -> BRK-B, BA.-GB -> BA.L, GALD-CH -> GALD.SW. */
export function yahooSymbol(ticker: string, known?: string): string {
  if (known) return known;
  const m = ticker.match(/^(.+?)\.?-([A-Z]{2})$/);
  if (m) {
    const suffix = Object.entries(CNBC_SUFFIX).find(([, c]) => c === m[2])?.[0];
    if (suffix) return `${m[1]}.${suffix}`;
  }
  return ticker.replace('.', '-');
}

const PRICE_TTL_MS = 15 * 60_000;

/** One shared history window for every page, so each ticker is fetched and cached once:
 *  from the 1st of the month a year and a bit ago (and never later than 1 Apr 2026, when our records start). */
export function historyFrom(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
  return d < '2026-04-01' ? d : '2026-04-01';
}
const ANALYST_TTL_MS = 12 * 3_600_000;
const FX_TTL_MS = 6 * 3_600_000;

// ---------- concurrency: a few calls at a time, and one call per key in flight ----------
const inflight = new Map<string, Promise<unknown>>();
function lane(size: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= size) await new Promise<void>((r) => queue.push(r));
    active++;
    try {
      return await fn();
    } finally {
      active--;
      queue.shift()?.();
    }
  };
}
const slot = lane(4);
/** Long histories go in their own lane, so a stalled one never holds up a price. */
const deepSlot = lane(4);
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = inflight.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** The longest a page waits for a provider when nothing is cached yet. Price providers can stall
 *  (Nasdaq holds connections open, CNBC and Yahoo refuse cloud servers), and a page that waits on
 *  them hangs until Cloud Run cuts it off at five minutes. */
const FIRST_FETCH_DEADLINE_MS = 10_000;

/** `p`, or `fallback` if it hasn't settled within `ms`. `p` keeps running and still fills the cache. */
function withDeadline<T>(p: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** Runs after the response is sent when there is a request; otherwise just starts it. */
function inBackground(fn: () => Promise<unknown>) {
  const run = () => fn().then(() => undefined, () => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}

/** A Nasdaq API call's data: null when Nasdaq answered with nothing, undefined when it couldn't be reached. */
function nasdaqData(url: string): Promise<any | null | undefined> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return slot(() => fetchWithRetry(url, { provider: 'Nasdaq', headers: NASDAQ_HEADERS, retries: 0, timeoutMs: NASDAQ_TIMEOUT_MS }))
    .then((r) => r.json())
    .then((j) => (j && typeof j === 'object' ? (j.data ?? null) : undefined))
    .catch(() => undefined);
}

// ---------- prices ----------
async function fromYahoo(symbol: string, from: string): Promise<PriceSeries> {
  const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000) - 7 * 86400;
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  // Yahoo serves the same data from two hosts and rate-limits them separately.
  let res: Response | null = null;
  for (const host of ['query1', 'query2']) {
    res = await fetchWithRetry(
      `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&period1=${p1}&period2=${p2}`,
      { provider: 'Yahoo Finance', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 10_000 },
    ).catch(() => null);
    if (res?.ok) break;
  }
  if (!res?.ok) throw new Error(`Yahoo responded ${res?.status ?? 'with no answer'}`);
  const r = (await res.json())?.chart?.result?.[0];
  const meta = r?.meta;
  if (!meta?.regularMarketPrice) throw new Error('Yahoo returned no price');
  const ts: number[] = r.timestamp ?? [];
  const closes: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
  const offset = (meta.gmtoffset ?? 0) as number;
  const points: PricePoint[] = [];
  ts.forEach((t, i) => {
    const c = closes[i];
    if (c !== null && c !== undefined && Number.isFinite(c)) points.push({ date: new Date((t + offset) * 1000).toISOString().slice(0, 10), close: c });
  });
  // Yahoo includes today's live bar; make sure the last point is the live price.
  const today = new Date(((meta.regularMarketTime ?? Date.now() / 1000) + offset) * 1000).toISOString().slice(0, 10);
  if (points.at(-1)?.date === today) points[points.length - 1].close = meta.regularMarketPrice;
  else points.push({ date: today, close: meta.regularMarketPrice });
  const prev = points.length >= 2 ? points[points.length - 2].close : meta.chartPreviousClose ?? null;
  return {
    symbol,
    points: dedupe(points),
    last: meta.regularMarketPrice,
    lastAt: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null,
    prevClose: prev,
    source: 'Yahoo Finance',
  };
}

async function fromTradingView(ticker: string): Promise<PriceSeries> {
  const q = await tvQuote(ticker);
  if (!q) throw new Error('TradingView has no price');
  const today = new Date().toISOString().slice(0, 10);
  return { symbol: ticker, points: [{ date: today, close: q.price }], last: q.price, lastAt: new Date().toISOString(), prevClose: q.prevClose, source: 'TradingView' };
}

function num(s: string | null | undefined): number | null {
  if (!s) return null;
  const n = Number(String(s).replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Daily closes from Nasdaq, which goes back ten years. */
async function nasdaqHistory(symbol: string, cls: 'stocks' | 'etf' | 'index', from: string, to: string): Promise<PricePoint[]> {
  const res = await fetchWithRetry(`https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol)}/historical?assetclass=${cls}&fromdate=${from}&todate=${to}&limit=9999`, {
    provider: 'Nasdaq', headers: NASDAQ_HEADERS, retries: 0, timeoutMs: NASDAQ_TIMEOUT_MS,
  });
  const rows: { date: string; close: string }[] = (await res.json().catch(() => null))?.data?.tradesTable?.rows ?? [];
  if (!rows.length) throw new Error('Nasdaq returned no history');
  return rows
    .map((r) => {
      const [m, d, y] = r.date.split('/');
      return { date: `${y}-${m}-${d}`, close: num(r.close) ?? NaN };
    })
    .filter((p) => Number.isFinite(p.close) && p.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function fromNasdaq(symbol: string, cls: 'stocks' | 'etf' | 'index', from: string): Promise<PriceSeries> {
  const to = new Date().toISOString().slice(0, 10);
  const sym = symbol; // Nasdaq's API takes class shares as "BRK.B"
  const [points, iRes] = await Promise.all([
    nasdaqHistory(sym, cls, from, to),
    fetchWithRetry(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym)}/info?assetclass=${cls}`, { provider: 'Nasdaq', headers: NASDAQ_HEADERS, retries: 0, timeoutMs: NASDAQ_TIMEOUT_MS }),
  ]);
  const info = (await iRes.json().catch(() => null))?.data?.primaryData;
  const last = num(info?.lastSalePrice) ?? points.at(-1)!.close;
  const change = num(info?.netChange);
  return {
    symbol,
    points: dedupe(points),
    last,
    lastAt: info?.lastTradeTimestamp ? new Date().toISOString() : null,
    prevClose: change !== null ? last - change : points.length >= 2 ? points[points.length - 2].close : null,
    source: 'Nasdaq',
  };
}

async function fromCnbc(symbol: string, from: string): Promise<PriceSeries> {
  const [cRes, qRes] = await Promise.all([
    fetchWithRetry(`https://ts-api.cnbc.com/harmony/app/charts/1Y.json?symbol=${encodeURIComponent(symbol)}`, { provider: 'CNBC', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 12_000 }),
    fetchWithRetry(
      `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(symbol)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`,
      { provider: 'CNBC', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 12_000 },
    ).catch(() => null),
  ]);
  const bars: { close: string; tradeTime: string }[] = (await cRes.json().catch(() => null))?.barData?.priceBars ?? [];
  const points = bars
    .map((b) => ({ date: `${b.tradeTime.slice(0, 4)}-${b.tradeTime.slice(4, 6)}-${b.tradeTime.slice(6, 8)}`, close: Number(b.close) }))
    .filter((p) => Number.isFinite(p.close) && p.close > 0 && p.date >= from);
  if (!points.length) throw new Error('CNBC returned no history');
  const quote = qRes ? (await qRes.json().catch(() => null))?.FormattedQuoteResult?.FormattedQuote?.[0] : null;
  const last = num(quote?.last);
  const lastDate: string | undefined = quote?.last_time?.slice(0, 10);
  if (last !== null && lastDate && /^\d{4}-\d{2}-\d{2}$/.test(lastDate)) {
    if (points.at(-1)!.date === lastDate) points[points.length - 1].close = last;
    else if (lastDate > points.at(-1)!.date) points.push({ date: lastDate, close: last });
  }
  const sorted = dedupe(points);
  return {
    symbol,
    points: sorted,
    last: sorted.at(-1)!.close,
    lastAt: lastDate ? new Date().toISOString() : null,
    prevClose: num(quote?.previous_day_closing) ?? (sorted.length >= 2 ? sorted[sorted.length - 2].close : null),
    source: 'CNBC',
  };
}

function dedupe(points: PricePoint[]): PricePoint[] {
  const m = new Map<string, number>();
  for (const p of points) m.set(p.date, p.close);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, close]) => ({ date, close }));
}

// ---------- long histories ----------
// CNBC answers quickly but only goes back two years. When a page needs more (the Playground back
// to 2016, a portfolio older than that), the older closes come from Nasdaq or Yahoo and are kept.

const DEEP_RETRY_MS = 10 * 60_000;
const deepTried = new Map<string, number>();

/** True when the history starts within a week of `from`, or no source goes back further. */
export function reachesBack(s: PriceSeries, from: string): boolean {
  if (!s.points.length) return false;
  return !!s.full || Date.parse(s.points[0].date) - Date.parse(from) <= 7 * 86_400_000;
}

/**
 * `s` with the older closes of `older` in front of it. The two are matched on the first day both
 * have, and the older ones restated by the difference, so a split or a pence/pounds mismatch
 * between sources doesn't show up as a jump. Null when they never overlap.
 */
export function withOlder(s: PriceSeries, older: PricePoint[]): PriceSeries | null {
  const start = s.points[0]?.date;
  if (!start || !older.length) return null;
  if (older[0].date >= start) return s;
  const ours = new Map(s.points.map((p) => [p.date, p.close]));
  const meet = older.find((p) => p.date >= start && ours.has(p.date));
  if (!meet || !(meet.close > 0)) return null;
  const k = ours.get(meet.date)! / meet.close;
  return { ...s, points: [...older.filter((p) => p.date < start).map((p) => ({ date: p.date, close: p.close * k })), ...s.points] };
}

/** A refreshed series, keeping the older closes already saved. */
function keepOlder(s: PriceSeries, saved: PriceSeries | undefined): PriceSeries {
  const joined = saved ? withOlder(s, saved.points) : null;
  return joined ? { ...joined, ...(saved!.full ? { full: true } : {}) } : s;
}

/** Fetches the closes older than `s` has, saves them, and returns the longer series (or `s` if nobody answers). */
function deepen(inst: Instrument, from: string, key: string, s: PriceSeries): Promise<PriceSeries> {
  if (!s.points.length || reachesBack(s, from)) return Promise.resolve(s);
  return once(`deep:${key}`, async () => {
    if (Date.now() - (deepTried.get(key) ?? 0) < DEEP_RETRY_MS) return s;
    deepTried.set(key, Date.now());
    const to = new Date().toISOString().slice(0, 10);
    const tries: Promise<PricePoint[]>[] = [];
    try {
      const older = await deepSlot(() => {
        // Nasdaq only answers for the right kind of listing, and not every caller knows which it is.
        if (inst.nasdaq === 'stocks' || inst.nasdaq === 'etf') for (const cls of ['stocks', 'etf'] as const) tries.push(nasdaqHistory(inst.ticker, cls, from, to));
        if (inst.yahoo !== '') tries.push(fromYahoo(yahooSymbol(inst.ticker, inst.yahoo), from).then((y) => y.points));
        return Promise.any(tries);
      });
      const joined = withOlder(s, older);
      if (!joined) return s;
      const out = { ...joined, full: true };
      await cacheSet(key, out).catch(() => {});
      return out;
    } catch {
      return s; // nobody answered; tried again later
    }
  });
}

/** Like getSeries, but waits (up to a limit) for up-to-date prices all the way back to `from`. */
export async function getLongSeries(inst: Instrument, from: string): Promise<PriceSeries> {
  const key = seriesKey(inst, from);
  let s = await getSeries(inst, from);
  if (s.points.length && isOutOfDate(s)) {
    const had = s;
    s = await withDeadline(refresh(inst, from, key, had), FIRST_FETCH_DEADLINE_MS, () => had);
  }
  const had = s;
  return withDeadline(deepen(inst, from, key, had), FIRST_FETCH_DEADLINE_MS, () => had);
}

const seriesKey = (inst: Instrument, from: string) => `mkt:v2:${inst.ticker}:${from}`;

/** One refresh per series at a time, shared by everyone waiting for it. */
const refresh = (inst: Instrument, from: string, key: string, saved?: PriceSeries) => once(`refresh:${key}`, () => refreshSeries(inst, from, key, saved));

/** Price history from `from` to today plus the latest price. Never throws. */
export async function getSeries(inst: Instrument, from: string): Promise<PriceSeries> {
  const key = seriesKey(inst, from);
  const s = await readSeries(inst, from, key);
  if (s.points.length && !reachesBack(s, from)) inBackground(() => deepen(inst, from, key, s));
  return s;
}

/** Series no provider had, so pages don't ask every provider again each time they load. */
const noPrices = new Map<string, { at: number; value: PriceSeries }>();
const NO_PRICES_RETRY_MS = 2 * 60_000;

function readSeries(inst: Instrument, from: string, key: string): Promise<PriceSeries> {
  return once(key, async () => {
    const cached = await cacheGet<PriceSeries>(key, PRICE_TTL_MS).catch(() => null);
    if (cached?.fresh) return cached.value;
    // Old data, however old: show it now and refresh in the background, so pages never wait on a
    // provider. Holdings whose last price is out of date are flagged on the page.
    if (cached) {
      void refresh(inst, from, key, cached.value);
      return cached.value;
    }
    // Nobody had it last time (delisted, say): show that at once, and look again in the background.
    const none = noPrices.get(key);
    if (none) {
      if (Date.now() - none.at > NO_PRICES_RETRY_MS) {
        noPrices.set(key, { ...none, at: Date.now() });
        inBackground(() => refresh(inst, from, key));
      }
      return { ...none.value };
    }
    return withDeadline(refresh(inst, from, key), FIRST_FETCH_DEADLINE_MS, () => ({
      symbol: inst.ticker, points: [], last: null, lastAt: null, prevClose: null, source: 'none',
      error: 'Price providers are slow to answer; try again in a minute.',
    }));
  });
}

async function refreshSeries(inst: Instrument, from: string, key: string, saved?: PriceSeries): Promise<PriceSeries> {
  {
    const errors: string[] = [];
    const tries: (() => Promise<PriceSeries>)[] = [];
    // CNBC first: from Cloud Run it answers quickly, while Nasdaq often holds the connection
    // open until it times out (seen 21 Dec 2026). Nasdaq stays as the fallback.
    tries.push(() => fromCnbc(cnbcSymbol(inst), from));
    if (inst.nasdaq) tries.push(() => fromNasdaq(inst.ticker, inst.nasdaq!, from));
    // yahooSymbol turns CNBC-style home listings (FSR-ZA) into Yahoo's (FSR.JO); CNBC has no JSE prices.
    if (inst.yahoo !== '') tries.push(() => fromYahoo(yahooSymbol(inst.ticker, inst.yahoo), from));
    // Last resort for home listings anywhere (Lima, Mumbai...): today's price only, no history.
    if (/-[A-Z]{2}$/.test(inst.ticker)) tries.push(() => fromTradingView(inst.ticker));
    for (const t of tries) {
      try {
        const s = keepOlder(await slot(t), saved);
        noPrices.delete(key);
        await cacheSet(key, s).catch(() => {});
        return s;
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
    if (saved) return { ...saved, error: `Couldn’t refresh (${errors.join('; ')}); showing saved prices.` };
    const none: PriceSeries = { symbol: inst.ticker, points: [], last: null, lastAt: null, prevClose: null, source: 'none', error: errors.join('; ') || 'No provider' };
    if (noPrices.size > 1000) noPrices.clear();
    noPrices.set(key, { at: Date.now(), value: none });
    return { ...none };
  }
}

export async function getMany(insts: Instrument[], from: string): Promise<Record<string, PriceSeries>> {
  const out: Record<string, PriceSeries> = {};
  await Promise.all(insts.map(async (i) => (out[i.ticker] = await getSeries(i, from))));
  return out;
}

/**
 * The S&P 500 index (price only), with the SPY fund as a fallback.
 * `through`: the last date the caller needs. An index series that already reaches it is used even if
 * today's close hasn't arrived, so a past month's report never switches to SPY. That matters because
 * SPY's history comes back dividend-adjusted, which reads about 0.2 points a year higher than the index.
 */
export function getSp500(from: string, through?: string) {
  // Some sources only give a year of history; the comparison needs it from `from`.
  const week = new Date(Date.parse(`${from}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const covers = (x: PriceSeries) => x.points.length > 0 && x.points[0].date <= week;
  return getSeries({ ticker: '^GSPC', yahoo: '^GSPC', nasdaq: null, cnbc: '.SPX' }, from).then(async (s) => {
    const last = s.points.at(-1)?.date;
    if (covers(s) && (!isOutOfDate(s) || (through && last && last >= through))) return s;
    // The SPY fund tracks the index within a few basis points and is also on Nasdaq.
    const spy = await getSeries({ ticker: 'SPY', yahoo: 'SPY', nasdaq: 'etf' }, from);
    if (covers(spy) && !isOutOfDate(spy)) return spy;
    if (s.points.length && !isOutOfDate(s)) return s;
    return spy.points.length ? spy : s;
  });
}

/** The most recent weekday before `now` (UTC), as YYYY-MM-DD. */
export function previousTradingDay(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  do d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

/** True when the latest price is older than the previous trading day's close. A failed
 *  refresh on a weekend, when Friday's close is still the right price, does not count.
 *  (Exchange holidays can cause an occasional false flag.) */
export function isOutOfDate(s: Pick<PriceSeries, 'points'>, now = new Date()): boolean {
  const last = s.points.at(-1)?.date;
  return !last || last < previousTradingDay(now);
}

/** One line per instrument whose price is genuinely stale, for the "prices out of date" alert. */
export function staleLines(series: PriceSeries[], label: (s: PriceSeries) => string = (s) => s.symbol, now = new Date()): string[] {
  return series
    .filter((s) => isOutOfDate(s, now))
    .map((s) => {
      const last = s.points.at(-1)?.date;
      return `${label(s)}: ${last ? `last price is from ${last}` : 'no price available'}${s.error ? ` (${s.error})` : ''}.`;
    });
}

// ---------- FX ----------
export interface FxRate {
  currency: string;
  perUsd: number | null; // units of currency per 1 USD
  date: string | null;
  source: string;
}

export function getFx(currency: string): Promise<FxRate> {
  const key = `fx:v1:${currency}`;
  return once(key, async () => {
    const cached = await cacheGet<FxRate>(key, FX_TTL_MS).catch(() => null);
    if (cached?.fresh) return cached.value;
    try {
      const res = await fetchWithRetry(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${currency}`, { provider: 'Frankfurter', retries: 1, timeoutMs: 8000 });
      const j = await res.json();
      const v: FxRate = { currency, perUsd: j?.rates?.[currency] ?? null, date: j?.date ?? null, source: 'European Central Bank (via Frankfurter)' };
      if (v.perUsd) await cacheSet(key, v).catch(() => {});
      return v;
    } catch {
      return cached?.value ?? { currency, perUsd: null, date: null, source: 'unavailable' };
    }
  });
}

// ---------- analysts and earnings dates ----------
export interface AnalystView {
  ticker: string;
  earningsDate: string | null; // YYYY-MM-DD
  earningsConfirmed: boolean;
  earningsTime: 'before open' | 'after close' | null;
  consensus: string | null; // "Buy", "Hold", "Sell", "Strong Buy"...
  buy: number | null;
  hold: number | null;
  sell: number | null;
  target: number | null; // average analyst price target
  targetLow: number | null;
  targetHigh: number | null;
  fetchedAt: string;
  source: string;
  error?: string | null;
  /** Average target ÷ price − 1 in the same currency; set when the price isn't in dollars. */
  upside?: number | null;
}

const MONTHS: Record<string, string> = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

export function parseEarnings(data: { announcement?: string; reportText?: string } | null | undefined) {
  const ann = data?.announcement ?? '';
  const m = ann.match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);
  const date = m ? `${m[3]}-${MONTHS[m[1]]}-${m[2].padStart(2, '0')}` : null;
  const text = data?.reportText ?? '';
  // Nasdaq says "is expected* to report" once the company has announced the date,
  // and "is estimated to report" when the date is a guess from past patterns.
  const confirmed = /expected\*? to report/i.test(text) && !/estimated/i.test(text);
  const time = /before market open/i.test(text) ? 'before open' : /after market close/i.test(text) ? 'after close' : null;
  return { date, confirmed, time: time as AnalystView['earningsTime'] };
}

export function getAnalyst(ticker: string): Promise<AnalystView> {
  const key = `analyst:v1:${ticker}`;
  return once(key, async () => {
    const cached = await cacheGet<AnalystView>(key, ANALYST_TTL_MS).catch(() => null);
    if (cached?.fresh) return cached.value;
    // Past its time: show what we have now and fetch a new one for next time.
    if (cached) {
      inBackground(() => once(`${key}:refresh`, () => fetchAnalyst(ticker, key, cached.value)));
      return cached.value;
    }
    return withDeadline(fetchAnalyst(ticker, key, null), FIRST_FETCH_DEADLINE_MS, () => emptyView(ticker, 'Nasdaq is slow to answer; try again in a minute.'));
  });
}

async function fetchAnalyst(ticker: string, key: string, prev: AnalystView | null): Promise<AnalystView> {
  const sym = encodeURIComponent(ticker);
  const [e, t, r] = await Promise.all(['earnings-date', 'targetprice', 'ratings'].map((path) => nasdaqData(`https://api.nasdaq.com/api/analyst/${sym}/${path}`)));
  if (e === undefined && t === undefined && r === undefined) return prev ?? emptyView(ticker, 'Nasdaq could not be reached.');
  if (!e && !t && !r) {
    // Nasdaq answered but has nothing (usually a non-US listing). Remember that too, so we don't ask on every page load.
    const v = emptyView(ticker, 'Not covered by Nasdaq (usually a non-US or over-the-counter listing).');
    await cacheSet(key, v).catch(() => {});
    return v;
  }
  const ed = parseEarnings(e);
  const co = t?.consensusOverview;
  const v: AnalystView = {
    ticker,
    earningsDate: ed.date,
    earningsConfirmed: ed.confirmed,
    earningsTime: ed.time,
    consensus: r?.meanRatingType ?? co?.consensus ?? null,
    buy: co?.buy ?? null,
    hold: co?.hold ?? null,
    sell: co?.sell ?? null,
    target: co?.priceTarget ?? null,
    targetLow: co?.lowPriceTarget ?? null,
    targetHigh: co?.highPriceTarget ?? null,
    fetchedAt: new Date().toISOString(),
    source: 'Nasdaq.com (Zacks / analyst consensus)',
  };
  await cacheSet(key, v).catch(() => {});
  return v;
}

function emptyView(ticker: string, error: string): AnalystView {
  return {
    ticker, earningsDate: null, earningsConfirmed: false, earningsTime: null, consensus: null, buy: null, hold: null, sell: null,
    target: null, targetLow: null, targetHigh: null, fetchedAt: new Date().toISOString(), source: 'none', error,
  };
}

export async function getAnalysts(tickers: string[]): Promise<Record<string, AnalystView>> {
  const out: Record<string, AnalystView> = {};
  await Promise.all(tickers.map(async (t) => (out[t] = await getAnalyst(t))));
  return out;
}

// ---------- a listing on any exchange, for assessments read from an annual report ----------

/** Quotes in minor units (pence, cents) and the major currency they belong to. */
const MINOR_UNITS: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ZAC: 'ZAR', ZAX: 'ZAR', ILA: 'ILS', ILa: 'ILS' };

export interface ListingQuote {
  symbol: string;
  name: string | null;
  exchange: string | null;
  /** Price in the major currency unit (pounds, not pence). */
  price: number;
  currency: string;
  /** Date of the last trade, YYYY-MM-DD. */
  lastDate: string | null;
}

export function listingFromCnbc(q: Record<string, unknown> | null | undefined, symbol: string): ListingQuote | null {
  const last = num(q?.last as string | undefined);
  const ccy = (q?.currencyCode as string | undefined) ?? null;
  if (last === null || !ccy) return null;
  const major = MINOR_UNITS[ccy];
  const lastTime = (q?.last_time as string | undefined)?.slice(0, 10) ?? null;
  return {
    symbol,
    name: (q?.name as string | undefined) ?? null,
    exchange: (q?.exchange as string | undefined) ?? null,
    price: major ? last / 100 : last,
    currency: major ?? ccy.toUpperCase(),
    lastDate: lastTime && /^\d{4}-\d{2}-\d{2}$/.test(lastTime) ? lastTime : null,
  };
}

/** Latest price of a CNBC symbol (e.g. BA.-GB) with its currency, from CNBC or else Yahoo (which has the JSE). Throws if none. */
export async function getListingQuote(symbol: string): Promise<ListingQuote> {
  const cnbc = await fetchWithRetry(
    `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent(symbol)}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json`,
    { provider: 'CNBC', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 12_000 },
  )
    .then(async (res) => listingFromCnbc((await res.json().catch(() => null))?.FormattedQuoteResult?.FormattedQuote?.[0], symbol))
    .catch(() => null);
  if (cnbc) return cnbc;
  const yahoo = await yahooListingQuote(symbol).catch(() => null);
  if (yahoo) return yahoo;
  const tv = await tvQuote(symbol).catch(() => null);
  if (tv) return { symbol, name: tv.name, exchange: tv.exchange, price: tv.price, currency: tv.currency, lastDate: new Date().toISOString().slice(0, 10) };
  throw new Error(`No price is available for ${symbol}.`);
}

export function listingFromYahooMeta(meta: Record<string, unknown> | null | undefined, symbol: string): ListingQuote | null {
  const last = typeof meta?.regularMarketPrice === 'number' ? meta.regularMarketPrice : null;
  const ccy = typeof meta?.currency === 'string' ? meta.currency : null;
  if (last === null || !ccy) return null;
  const major = MINOR_UNITS[ccy];
  const t = typeof meta?.regularMarketTime === 'number' ? meta.regularMarketTime : null;
  const off = typeof meta?.gmtoffset === 'number' ? meta.gmtoffset : 0;
  return {
    symbol,
    name: ((meta?.longName ?? meta?.shortName) as string | undefined) ?? null,
    exchange: (meta?.fullExchangeName as string | undefined) ?? null,
    price: major ? last / 100 : last,
    currency: major ?? ccy.toUpperCase(),
    lastDate: t ? new Date((t + off) * 1000).toISOString().slice(0, 10) : null,
  };
}

async function yahooListingQuote(symbol: string): Promise<ListingQuote | null> {
  const y = yahooSymbol(symbol);
  for (const host of ['query1', 'query2']) {
    const res = await fetchWithRetry(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?range=5d&interval=1d`, {
      provider: 'Yahoo Finance',
      headers: { 'User-Agent': UA },
      retries: 1,
      timeoutMs: 10_000,
    }).catch(() => null);
    if (!res?.ok) continue;
    const out = listingFromYahooMeta((await res.json().catch(() => null))?.chart?.result?.[0]?.meta, symbol);
    if (out) return out;
  }
  return null;
}

// ---------- company page: Nasdaq summary, profile and headlines ----------

export interface NasdaqSummary {
  name: string | null;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  high52: number | null;
  low52: number | null;
  dividend: number | null;
  yieldPct: number | null;
  exDividend: string | null;
  avgVolume: number | null;
  description: string | null;
  fetchedAt: string;
}

const MON: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
/** "Sep 4, 2026" -> "2026-09-04" */
export function nasdaqDate(s: string | null | undefined): string | null {
  const m = s?.match(/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/);
  if (!m || MON[m[1]] === undefined) return null;
  return new Date(Date.UTC(Number(m[3]), MON[m[1]], Number(m[2]))).toISOString().slice(0, 10);
}

/** Sector, market value, 52-week range, dividend and description. US listings only; null when Nasdaq has nothing. */
export function getNasdaqSummary(ticker: string): Promise<NasdaqSummary | null> {
  const key = `nasdaq:summary:v2:${ticker}`;
  return once(key, async () => {
    const cached = await cacheGet<NasdaqSummary | null>(key, 6 * 3_600_000).catch(() => null);
    if (cached?.fresh) return cached.value;
    if (cached) {
      inBackground(() => once(`${key}:refresh`, () => fetchSummary(ticker, key, cached.value)));
      return cached.value;
    }
    return withDeadline(fetchSummary(ticker, key, null), FIRST_FETCH_DEADLINE_MS, () => null);
  });
}

async function fetchSummary(ticker: string, key: string, prev: NasdaqSummary | null): Promise<NasdaqSummary | null> {
  const sym = encodeURIComponent(ticker);
  const [sum, prof] = await Promise.all([
    nasdaqData(`https://api.nasdaq.com/api/quote/${sym}/summary?assetclass=stocks`),
    nasdaqData(`https://api.nasdaq.com/api/company/${sym}/company-profile`),
  ]);
  if (sum === undefined && prof === undefined) return prev;
  const d = sum?.summaryData;
  if (!d && !prof) {
    // Nasdaq has nothing on it; remember that rather than asking again on every load.
    await cacheSet(key, null).catch(() => {});
    return null;
  }
  const hl = (d?.FiftTwoWeekHighLow?.value as string | undefined)?.split('/') ?? [];
  const real = (x: unknown) => (typeof x === 'string' && x.trim() && !/^(N\/A|--)$/i.test(x.trim()) ? x.trim() : null);
  const v: NasdaqSummary = {
    name: real(prof?.CompanyName?.value),
    sector: real(prof?.Sector?.value) ?? real(d?.Sector?.value),
    industry: real(prof?.Industry?.value) ?? real(d?.Industry?.value),
    marketCap: num(d?.MarketCap?.value),
    high52: num(hl[0]),
    low52: num(hl[1]),
    dividend: num(d?.AnnualizedDividend?.value),
    yieldPct: num(d?.Yield?.value),
    exDividend: nasdaqDate(d?.ExDividendDate?.value),
    avgVolume: num(d?.AverageVolume?.value),
    description: prof?.CompanyDescription?.value ?? null,
    fetchedAt: new Date().toISOString(),
  };
  await cacheSet(key, v).catch(() => {});
  return v;
}

export interface Headline {
  title: string;
  url: string;
  date: string; // ISO
  source: string | null;
}

const xmlText = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;(amp;)?/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").trim();

export function parseRss(xml: string, max = 8): Headline[] {
  const out: Headline[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const tag = (t: string) => m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1];
    const title = tag('title');
    const link = tag('link');
    const date = tag('pubDate');
    if (!title || !link || !/^https:\/\//.test(xmlText(link))) continue;
    const d = date ? new Date(xmlText(date)) : null;
    out.push({ title: xmlText(title), url: xmlText(link), date: d && !isNaN(+d) ? d.toISOString() : '', source: tag('dc:creator') ? xmlText(tag('dc:creator')!) : null });
    if (out.length >= max) break;
  }
  return out;
}

/** Latest headlines mentioning the company, from Nasdaq.com's news feed. */
export function getHeadlines(ticker: string): Promise<Headline[]> {
  const key = `nasdaq:news:v1:${ticker}`;
  return once(key, async () => {
    const cached = await cacheGet<Headline[]>(key, 2 * 3_600_000).catch(() => null);
    if (cached?.fresh) return cached.value;
    try {
      const res = await slot(() =>
        fetchWithRetry(`https://www.nasdaq.com/feed/rssoutbound?symbol=${encodeURIComponent(ticker)}`, { provider: 'Nasdaq', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 10_000 }),
      );
      const items = parseRss(await res.text());
      await cacheSet(key, items).catch(() => {});
      return items;
    } catch {
      return cached?.value ?? [];
    }
  });
}
