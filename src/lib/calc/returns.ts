// Shareholder-return scenarios over a fixed holding period.
//
// Deliberately simpler than the DCF: a per-share starting metric grows at a stated
// rate, is valued at a stated exit multiple, and pays out a stated share as dividends
// along the way. The annualised return is the internal rate of return of paying the
// entry price today and receiving those dividends and the exit price.
//
// Every scenario uses the same holding period so bear, base and bull are comparable.

export type ScenarioMetric = 'eps' | 'fcfPerShare' | 'bvps';

export interface ScenarioInputs {
  /** Starting per-share metric (working EPS or FCF per share), reporting currency. */
  startMetric: number;
  /** Annual growth in the per-share metric, as a decimal. */
  growth: number;
  /** Multiple of the final-year metric paid at exit (P/E or P/FCF). */
  exitMultiple: number;
  /** Share of each year's metric paid out as dividends, 0–1. */
  payoutRatio: number;
  years: number;
}

export interface ScenarioYear {
  year: number;
  metric: number;
  dividend: number;
}

export interface ScenarioResult {
  ok: true;
  path: ScenarioYear[];
  exitMetric: number;
  exitPrice: number;
  totalDividends: number;
}

export interface Unavailable {
  ok: false;
  reason: string;
}

export function projectScenario(s: ScenarioInputs): ScenarioResult | Unavailable {
  if (!Number.isFinite(s.startMetric)) return { ok: false, reason: 'No starting metric is available.' };
  if (!(s.years >= 1 && s.years <= 15)) return { ok: false, reason: 'Holding period must be 1–15 years.' };
  if (!(s.exitMultiple >= 0)) return { ok: false, reason: 'Exit multiple must be zero or positive.' };
  if (!(s.payoutRatio >= 0 && s.payoutRatio <= 1)) return { ok: false, reason: 'Payout ratio must be between 0% and 100%.' };

  const path: ScenarioYear[] = [];
  let m = s.startMetric;
  for (let y = 1; y <= s.years; y++) {
    m = m * (1 + s.growth);
    // No dividend is paid out of a loss.
    path.push({ year: y, metric: m, dividend: m > 0 ? m * s.payoutRatio : 0 });
  }
  const exitMetric = m;
  // A negative metric at exit cannot be capitalised on a multiple; the scenario then
  // values the share at zero, which is stated rather than hidden.
  const exitPrice = exitMetric > 0 ? exitMetric * s.exitMultiple : 0;
  return {
    ok: true,
    path,
    exitMetric,
    exitPrice,
    totalDividends: path.reduce((t, p) => t + p.dividend, 0),
  };
}

/**
 * Annualised return (IRR) for paying `entryPrice` now and receiving the dividends at
 * each year end plus the exit price at the final year end.
 */
export function annualisedReturn(entryPrice: number, r: ScenarioResult): { ok: true; irr: number; multiple: number } | Unavailable {
  if (!(entryPrice > 0)) return { ok: false, reason: 'No entry price.' };
  const flows = r.path.map((p, i) => p.dividend + (i === r.path.length - 1 ? r.exitPrice : 0));
  const npv = (rate: number) => flows.reduce((t, f, i) => t + f / (1 + rate) ** (i + 1), 0) - entryPrice;
  const totalBack = flows.reduce((a, b) => a + b, 0);
  const multiple = totalBack / entryPrice;
  if (totalBack <= 0) return { ok: true, irr: -1, multiple };
  let lo = -0.9999;
  let hi = 10;
  if (npv(lo) < 0 || npv(hi) > 0) return { ok: false, reason: 'Return is outside the solvable range.' };
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (npv(mid) > 0) lo = mid;
    else hi = mid;
  }
  return { ok: true, irr: (lo + hi) / 2, multiple };
}
