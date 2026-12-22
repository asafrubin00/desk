// Portfolio arithmetic. Pure functions: ledger + prices in, numbers out.
//
// Conventions
// - Everything is in the account's currency, prices included (converted before they get
//   here). A buy's cost is the cash the broker actually took (shares + all costs).
// - Prices from the data providers are split-adjusted, so share counts bought before a
//   split are restated to today's share basis.
// - "Average cost" spreads fees into the cost of each share, so a holding shows a
//   small loss the day it's bought. That's the true position.
// - Performance over a period is time-weighted: money added or taken out doesn't
//   count as gain or loss. It answers "how did our choices do?".

import type { LedgerEntry } from '../books/types';

export interface PricePoint {
  date: string; // YYYY-MM-DD
  close: number;
}

export interface PriceSeries {
  symbol: string;
  points: PricePoint[]; // ascending by date
  last: number | null; // latest price
  lastAt: string | null; // ISO time of latest price
  prevClose: number | null; // previous day's close, for "today" change
  source: string;
  error?: string | null;
  /** A long-history source has filled this in as far back as it goes (see withOlder in server/market.ts). */
  full?: boolean;
}

export interface Position {
  ticker: string;
  account: string;
  qty: number;
  cost: number; // paid for the shares still held, in the account currency
  avgCost: number; // cost per share
  price: number | null;
  value: number | null;
  gain: number | null; // value - cost
  gainPct: number | null;
  dayChange: number | null; // account currency
  dayChangePct: number | null;
  dividends: number; // net received
  fees: number; // trading fees paid on the shares bought
  firstBought: string | null;
}

export interface BookSummary {
  positions: Position[];
  cashByAccount: Record<string, number>;
  cash: number;
  invested: number; // value of holdings
  value: number; // holdings + cash
  deposits: number; // money put in
  withdrawals: number; // money taken out (positive number)
  netContributed: number;
  totalGain: number; // value - netContributed
  totalGainPct: number | null;
  dayChange: number;
  dividends: number;
  interest: number;
  accountFees: number; // platform, custody, VAT (net of reversals)
  tradingFees: number;
  realisedGain: number;
  missingPrices: string[];
}

const EPS = 1e-9;

// Within a day: money in and buys before sells. A broker account can't sell shares it doesn't
// hold, so a buy and a sale of the same shares on one day must have happened in that order.
const DAY_ORDER: Partial<Record<LedgerEntry['kind'], number>> = { deposit: 0, split: 1, buy: 2, sell: 4, withdrawal: 5 };

function sortEntries(entries: LedgerEntry[]) {
  return [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (DAY_ORDER[a.kind] ?? 3) - (DAY_ORDER[b.kind] ?? 3)));
}

/** Multiplier to restate a share count on `date` to today's basis, from later splits. */
function splitFactor(entries: LedgerEntry[], ticker: string, date: string): number {
  let f = 1;
  for (const e of entries) if (e.kind === 'split' && e.ticker === ticker && e.date > date && e.qty) f *= e.qty;
  return f;
}

/** Holdings on a given date (inclusive), on today's share basis. */
export function holdingsOn(entries: LedgerEntry[], date: string): Map<string, number> {
  const q = new Map<string, number>();
  for (const e of entries) {
    if (e.date > date || !e.ticker) continue;
    if (e.kind === 'buy' || e.kind === 'sell') {
      const n = (e.qty ?? 0) * splitFactor(entries, e.ticker, e.date) * (e.kind === 'sell' ? -1 : 1);
      q.set(e.ticker, (q.get(e.ticker) ?? 0) + n);
    }
  }
  for (const [k, v] of q) if (Math.abs(v) < EPS) q.delete(k);
  return q;
}

export function cashOn(entries: LedgerEntry[], date: string): number {
  let c = 0;
  for (const e of entries) if (e.date <= date) c += e.amount;
  return c;
}

/** Closing price on or before `date` (carries the last close over weekends and holidays). */
export function closeOn(series: PriceSeries | undefined, date: string): number | null {
  if (!series || !series.points.length) return null;
  const pts = series.points;
  let lo = 0;
  let hi = pts.length - 1;
  if (pts[0].date > date) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].date <= date) lo = mid;
    else hi = mid - 1;
  }
  return pts[lo].close;
}

export function summarise(
  rawEntries: LedgerEntry[],
  prices: Record<string, PriceSeries>,
  accountOf: (ticker: string) => string,
  /** The account's currency: trading costs are worked out for buys priced in it. */
  base = 'USD',
): BookSummary {
  const entries = sortEntries(rawEntries);
  type Acc = { qty: number; cost: number; dividends: number; fees: number; first: string | null };
  const pos = new Map<string, Acc>();
  const get = (t: string) => {
    let p = pos.get(t);
    if (!p) pos.set(t, (p = { qty: 0, cost: 0, dividends: 0, fees: 0, first: null }));
    return p;
  };
  const cashByAccount: Record<string, number> = {};
  let deposits = 0;
  let withdrawals = 0;
  let dividends = 0;
  let interest = 0;
  let accountFees = 0;
  let tradingFees = 0;
  let realisedGain = 0;

  for (const e of entries) {
    cashByAccount[e.account] = (cashByAccount[e.account] ?? 0) + e.amount;
    switch (e.kind) {
      case 'deposit':
        deposits += e.amount;
        break;
      case 'withdrawal':
        withdrawals += -e.amount;
        break;
      case 'interest':
        interest += e.amount;
        break;
      case 'fee':
        accountFees += -e.amount;
        break;
      case 'dividend':
        dividends += e.amount;
        if (e.ticker) get(e.ticker).dividends += e.amount;
        break;
      case 'buy': {
        if (!e.ticker) break;
        const p = get(e.ticker);
        const n = (e.qty ?? 0) * splitFactor(entries, e.ticker, e.date);
        p.qty += n;
        p.cost += -e.amount;
        p.first ??= e.date;
        if (e.price && e.qty && (e.currency ?? base) === base) {
          const fee = -e.amount - e.qty * e.price;
          p.fees += fee;
          tradingFees += fee;
        }
        break;
      }
      case 'sell': {
        if (!e.ticker) break;
        const p = get(e.ticker);
        const n = (e.qty ?? 0) * splitFactor(entries, e.ticker, e.date);
        const avg = p.qty > EPS ? p.cost / p.qty : 0;
        const removed = avg * n;
        realisedGain += e.amount - removed;
        p.qty -= n;
        p.cost -= removed;
        if (p.qty < EPS) {
          p.qty = 0;
          p.cost = 0;
        }
        break;
      }
      case 'split':
        break; // handled by restating quantities
    }
  }

  const missingPrices: string[] = [];
  const positions: Position[] = [];
  let invested = 0;
  let dayChange = 0;
  for (const [ticker, p] of pos) {
    if (p.qty < EPS) continue;
    const s = prices[ticker];
    const price = s?.last ?? null;
    if (price === null) missingPrices.push(ticker);
    const value = price === null ? null : price * p.qty;
    const dc = price !== null && s?.prevClose ? (price - s.prevClose) * p.qty : null;
    if (value !== null) invested += value;
    if (dc !== null) dayChange += dc;
    positions.push({
      ticker,
      account: accountOf(ticker),
      qty: p.qty,
      cost: p.cost,
      avgCost: p.cost / p.qty,
      price,
      value,
      gain: value === null ? null : value - p.cost,
      gainPct: value === null || p.cost <= 0 ? null : value / p.cost - 1,
      dayChange: dc,
      dayChangePct: price !== null && s?.prevClose ? price / s.prevClose - 1 : null,
      dividends: p.dividends,
      fees: p.fees,
      firstBought: p.first,
    });
  }
  const cash = Object.values(cashByAccount).reduce((a, b) => a + b, 0);
  const value = invested + cash;
  const netContributed = deposits - withdrawals;
  return {
    positions,
    cashByAccount,
    cash,
    invested,
    value,
    deposits,
    withdrawals,
    netContributed,
    totalGain: value - netContributed,
    totalGainPct: netContributed > 0 ? value / netContributed - 1 : null,
    dayChange,
    dividends,
    interest,
    accountFees,
    tradingFees,
    realisedGain,
    missingPrices,
  };
}

export interface ValuePoint {
  date: string;
  value: number;
  flow: number; // money added (+) or taken out (−) that day
}

/** Every weekday from the first entry to `end`, valued at that day's close. */
export function valueSeries(rawEntries: LedgerEntry[], prices: Record<string, PriceSeries>, end: string): ValuePoint[] {
  const entries = sortEntries(rawEntries);
  if (!entries.length) return [];
  const out: ValuePoint[] = [];
  const d = new Date(`${entries[0].date}T00:00:00Z`);
  const stop = new Date(`${end}T00:00:00Z`);
  while (d <= stop) {
    const day = d.getUTCDay();
    const iso = d.toISOString().slice(0, 10);
    if (day !== 0 && day !== 6) {
      let v = cashOn(entries, iso);
      for (const [t, q] of holdingsOn(entries, iso)) {
        const c = closeOn(prices[t], iso);
        if (c !== null) v += c * q;
      }
      // Money moved at the weekend counts on the next weekday, so it isn't mistaken for a gain.
      const since = out.at(-1)?.date ?? '';
      const flow = entries
        .filter((e) => e.date > since && e.date <= iso && (e.kind === 'deposit' || e.kind === 'withdrawal'))
        .reduce((a, e) => a + e.amount, 0);
      out.push({ date: iso, value: v, flow });
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/**
 * Time-weighted return between two dates, and the cumulative path for a chart.
 * Each day's growth is (value − money added that day) ÷ yesterday's value.
 */
export function timeWeighted(series: ValuePoint[], from: string, to: string): { ret: number | null; path: { date: string; ret: number }[] } {
  const pts = series.filter((p) => p.date >= from && p.date <= to);
  // Start from the last value on or before `from` so day one's move is counted.
  const before = series.filter((p) => p.date < from).at(-1);
  const startIdx = before ? series.indexOf(before) : series.indexOf(pts[0]);
  const window = series.slice(startIdx, series.indexOf(pts.at(-1)!) + 1);
  if (window.length < 2) return { ret: null, path: [] };
  // Each day: gain over the money at work, counting the day's deposits or withdrawals as there
  // for half the day (Modified Dietz), since money put in is usually invested that day.
  // Days when the account is all but empty (sold out and withdrawn, say) are skipped: a few
  // pence of interest on a near-zero balance isn't a return worth compounding.
  const scale = Math.max(...window.map((p) => Math.abs(p.value)), 1);
  const floor = Math.max(1, scale * 0.01);
  let growth = 1;
  const path: { date: string; ret: number }[] = [{ date: window[0].date, ret: 0 }];
  for (let i = 1; i < window.length; i++) {
    const prev = window[i - 1].value;
    const { value, flow } = window[i];
    const base = prev + flow / 2;
    if (base > floor) growth *= 1 + (value - prev - flow) / base;
    path.push({ date: window[i].date, ret: growth - 1 });
  }
  return { ret: growth - 1, path };
}

/** Simple price return of a benchmark between two dates, and its path. */
export function benchmarkPath(series: PriceSeries | undefined, from: string, to: string): { ret: number | null; path: { date: string; ret: number }[] } {
  if (!series?.points.length) return { ret: null, path: [] };
  // Same convention as timeWeighted: measured from the last close before `from`.
  const prior = series.points.filter((p) => p.date < from).at(-1) ?? series.points.find((p) => p.date >= from);
  if (!prior) return { ret: null, path: [] };
  const base = prior.close;
  // Prices that start well after `from` would compare two different periods, so no return is given.
  const covers = Date.parse(prior.date) - Date.parse(from) <= 7 * 86_400_000;
  const path = series.points.filter((p) => p.date >= prior.date && p.date <= to).map((p) => ({ date: p.date, ret: p.close / base - 1 }));
  const last = closeOn(series, to);
  return { ret: last && covers ? last / base - 1 : null, path };
}
