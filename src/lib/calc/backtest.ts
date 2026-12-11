// Back-test a paper portfolio. Pure and client-safe so the Playground recalculates as you type.
//
// Inputs are total-return indexes in US dollars (dividends reinvested where the source has them)
// and the pounds-per-dollar rate by day. The portfolio buys its weights on the start date, holds,
// and optionally resets to the weights on the first trading day of each quarter or year.
// Unallocated money is cash and earns nothing. A position that only starts trading later
// sits in cash until its first day, then is bought.

export interface Series {
  dates: string[];
  /** Total-return index in USD, one per date. */
  v: number[];
}

export interface BacktestInput {
  positions: { id: string; ticker: string; weight: number }[];
  series: Record<string, Series | undefined>;
  /** Pounds per dollar by date (any days; looked up as of each date). */
  fx: Series;
  /** Benchmarks drawn alongside, by label. */
  benchmarks: Record<string, Series | undefined>;
  start: string;
  end?: string;
  rebalance: 'none' | 'quarterly' | 'yearly';
  amount: number;
  amountCurrency: 'GBP' | 'USD';
  currency: 'GBP' | 'USD';
}

export interface Stats {
  totalReturn: number;
  /** Compound yearly return; null under ~3 months, where it means little. */
  annual: number | null;
  worstDrop: number;
  worstDropFrom: string | null;
  worstDropTo: string | null;
  endValue: number;
}

export interface BacktestResult {
  dates: string[];
  value: number[];
  benchmarks: { label: string; value: number[] }[];
  stats: Stats;
  benchStats: Record<string, Stats>;
  /** Per position: money made or lost in the display currency, and its weight at the end. */
  contributions: { id: string; ticker: string; gain: number; endWeight: number; ret: number | null; boughtOn: string | null }[];
  cashEndWeight: number;
  /** Positions with no price history at all. */
  missing: string[];
  /** Positions bought after the start because they hadn't listed yet. */
  late: { ticker: string; date: string }[];
  start: string;
  end: string;
}

/** Value of a series on or before `date` (last known), or null if it hasn't started. */
export function asOf(s: Series, date: string, from = 0): { v: number | null; i: number } {
  let i = from;
  if (!s.dates.length || s.dates[0] > date) return { v: null, i: 0 };
  while (i + 1 < s.dates.length && s.dates[i + 1] <= date) i++;
  return { v: s.v[i], i };
}

const periodKey = (d: string, r: BacktestInput['rebalance']) => (r === 'yearly' ? d.slice(0, 4) : r === 'quarterly' ? `${d.slice(0, 4)}Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3)}` : '');

export function stats(dates: string[], value: number[]): Stats {
  const first = value[0] ?? 0;
  const last = value.at(-1) ?? 0;
  let peak = first;
  let peakAt = dates[0] ?? null;
  let worst = 0;
  let wFrom: string | null = null;
  let wTo: string | null = null;
  for (let i = 0; i < value.length; i++) {
    if (value[i] > peak) {
      peak = value[i];
      peakAt = dates[i];
    }
    const dd = peak > 0 ? value[i] / peak - 1 : 0;
    if (dd < worst) {
      worst = dd;
      wFrom = peakAt;
      wTo = dates[i];
    }
  }
  const years = dates.length > 1 ? (Date.parse(dates.at(-1)!) - Date.parse(dates[0])) / (365.25 * 86_400_000) : 0;
  const totalReturn = first > 0 ? last / first - 1 : 0;
  return { totalReturn, annual: years >= 0.25 && first > 0 ? Math.pow(last / first, 1 / years) - 1 : null, worstDrop: worst, worstDropFrom: wFrom, worstDropTo: wTo, endValue: last };
}

/** Each date's last known value of a series (forward-filled), or null before it starts. O(n + m). */
export function align(s: Series | undefined, dates: string[]): (number | null)[] {
  const out: (number | null)[] = new Array(dates.length).fill(null);
  if (!s?.dates.length) return out;
  let i = -1;
  for (let t = 0; t < dates.length; t++) {
    while (i + 1 < s.dates.length && s.dates[i + 1] <= dates[t]) i++;
    out[t] = i >= 0 ? s.v[i] : null;
  }
  return out;
}

export function backtest(inp: BacktestInput): BacktestResult | null {
  const end = inp.end ?? '9999-12-31';
  // The calendar: every date any benchmark or position traded, within the window.
  const cal = new Set<string>();
  for (const s of [...Object.values(inp.benchmarks), ...inp.positions.map((p) => inp.series[p.ticker])]) s?.dates.forEach((d) => d >= inp.start && d <= end && cal.add(d));
  const dates = [...cal].sort();
  if (dates.length < 2) return null;

  const fxs = align(inp.fx, dates);
  const fx0 = fxs.find((x) => x !== null && x > 0) ?? inp.fx.v.find((x) => x > 0) ?? null;
  if ((inp.currency === 'GBP' || inp.amountCurrency === 'GBP') && !fx0) return null;
  const fxAt = (t: number) => fxs[t] ?? fx0!;
  const startUsd = inp.amountCurrency === 'USD' ? inp.amount : inp.amount / fxAt(0);
  const conv = (usd: number, t: number) => (inp.currency === 'USD' ? usd : usd * fxAt(t));

  const missing = inp.positions.filter((p) => !inp.series[p.ticker]?.dates.length).map((p) => p.ticker);
  const live = inp.positions.filter((p) => p.weight > 0 && inp.series[p.ticker]?.dates.length);
  const px = live.map((p) => align(inp.series[p.ticker], dates));
  const units = live.map(() => 0);
  const bought: (string | null)[] = live.map(() => null);
  const cost = live.map(() => 0);
  const realised = live.map(() => 0); // money taken out (+) or put in (−) by rebalancing, in USD
  // The same flows in the display currency at each day's rate, so gains include the currency move.
  const costC = live.map(() => 0);
  const realisedC = live.map(() => 0);
  let cash = startUsd;
  const valueUsd: number[] = [];
  const late: { ticker: string; date: string }[] = [];
  let period = periodKey(dates[0], inp.rebalance);
  const held = (t: number) => units.reduce((a, u, k) => a + u * (px[k][t] ?? 0), 0);

  for (let t = 0; t < dates.length; t++) {
    const d = dates[t];
    // Buy anything not yet held that now has a price (day one, or the day it lists).
    const total0 = cash + held(t);
    live.forEach((p, k) => {
      const price = px[k][t];
      if (bought[k] === null && price) {
        const amt = Math.min(cash, total0 * p.weight);
        units[k] = amt / price;
        cost[k] = amt;
        costC[k] = conv(amt, t);
        cash -= amt;
        bought[k] = d;
        if (t > 0) late.push({ ticker: p.ticker, date: d });
      }
    });
    // Rebalance on the first trading day of a new period.
    const pk = periodKey(d, inp.rebalance);
    if (inp.rebalance !== 'none' && pk !== period) {
      period = pk;
      const total = cash + held(t);
      let spent = 0;
      live.forEach((p, k) => {
        const price = px[k][t];
        if (bought[k] === null || !price) return;
        const want = total * p.weight;
        realised[k] += units[k] * price - want;
        realisedC[k] += conv(units[k] * price - want, t);
        units[k] = want / price;
        spent += want;
      });
      cash = total - spent;
    }
    valueUsd.push(cash + held(t));
  }
  const value = valueUsd.map((v, t) => conv(v, t));

  const benchmarks: { label: string; value: number[] }[] = [];
  const benchStats: Record<string, Stats> = {};
  for (const [label, s] of Object.entries(inp.benchmarks)) {
    const a = align(s, dates);
    const b0 = a.find((x) => x !== null && x > 0);
    if (!b0) continue;
    const vals = a.map((x, t) => conv(startUsd * ((x ?? b0) / b0), t));
    benchmarks.push({ label, value: vals });
    benchStats[label] = stats(dates, vals);
  }

  const last = dates.length - 1;
  const endUsd = valueUsd[last];
  const contributions = inp.positions.map((p) => {
    const k = live.findIndex((x) => x.id === p.id);
    if (k < 0) return { id: p.id, ticker: p.ticker, gain: 0, endWeight: 0, ret: null, boughtOn: null };
    const endVal = units[k] * (px[k][last] ?? 0);
    return { id: p.id, ticker: p.ticker, gain: conv(endVal, last) + realisedC[k] - costC[k], endWeight: endUsd > 0 ? endVal / endUsd : 0, ret: cost[k] > 0 ? (endVal + realised[k]) / cost[k] - 1 : null, boughtOn: bought[k] };
  });
  return { dates, value, benchmarks, stats: stats(dates, value), benchStats, contributions, cashEndWeight: endUsd > 0 ? cash / endUsd : 0, missing, late, start: dates[0], end: dates[last] };
}
