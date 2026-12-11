// Dataset + assumptions → every calculated figure the assessment shows.
//
// Pure and deterministic: runs in the browser so assumptions update instantly, and on
// the server to render saved versions. Nothing here fetches, guesses or rounds for
// display. Every figure that is unavailable carries the reason.

import type { Dataset, Fig, FinYear } from '../dataset';
import { buildWacc, impliedInitialGrowth, runDcf, sensitivity, type DcfInputs, type DcfResult, type SensitivityGrid } from './dcf';
import { adjustmentPerShare, workingEps, type Adjustment } from './earnings';
import { annualisedReturn, projectScenario, type ScenarioMetric } from './returns';
export type { ScenarioMetric };

export type CaseName = 'bear' | 'base' | 'bull';

export interface ScenarioAssumption {
  growth: number;
  exitMultiple: number;
  payoutRatio: number;
  narrative: string;
}

export interface Assumptions {
  // Cash-flow basis for the DCF
  cashFlowPeriod: 'ttm' | 'fy' | 'avg3' | 'custom';
  customBaseCashFlow: number | null;
  customBaseNote: string;
  capexBasis: 'reported' | 'da-proxy';
  deductSbc: boolean;
  deductFinanceLeaseAssets: boolean;
  unleverInterest: boolean;
  // Net debt definition
  includeFinanceLeases: boolean;
  includeOperatingLeases: boolean;
  includeLongTermInvestments: boolean;
  // Discount rate
  waccMode: 'direct' | 'build';
  wacc: number;
  costOfEquity: number;
  preTaxCostOfDebt: number;
  taxRate: number;
  // DCF growth
  initialGrowth: number;
  terminalGrowth: number;
  years: number;
  // Earnings
  epsPeriod: 'fy' | 'ttm';
  adjustments: Adjustment[];
  // Scenarios
  horizonYears: number;
  scenarioMetric: ScenarioMetric;
  scenarios: Record<CaseName, ScenarioAssumption>;
  requiredReturn: number;
  // Prices
  entryPrice: number | null;
  manualPrice: { value: number; note: string; enteredAt: string } | null;
  // Which assumption sets a person has actually reviewed. Defaults are placeholders.
  // For banks and insurers, cashFlow means the bank/insurer figures and dcf the price-to-book inputs.
  reviewed: { cashFlow: boolean; dcf: boolean; scenarios: boolean; earnings: boolean };
  /** Banks and insurers only: inputs for price to book. Absent on other companies. */
  fin?: FinAssumptions;
}

export interface FinAssumptions {
  /** Return on (tangible) equity we expect the business to sustain. */
  roe: number;
  /** Long-run growth in book value and earnings. */
  growth: number;
  /** Return shareholders require. */
  costOfEquity: number;
  /** Value against tangible book (banks) or total book (insurers). */
  tangible: boolean;
}

export interface FinYearView {
  label: string;
  roe: number | null;
  rote: number | null;
  /** Provisions for bad loans as a share of average loans. */
  costOfRisk: number | null;
  /** Non-interest expense ÷ (net interest income + non-interest income). Lower is better. */
  efficiency: number | null;
  loansToDeposits: number | null;
  equityToAssets: number | null;
  /** Claims ÷ premiums earned. */
  lossRatio: number | null;
  /** Net income less after-tax investment gains (an approximation of operating earnings). */
  netIncomeExGains: number | null;
  row: FinYear;
}

export interface FinancialAnalysis {
  kind: 'bank' | 'insurer';
  years: FinYearView[];
  latestAsOf: string | null;
  commonEquity: Maybe<number>;
  tangibleCommonEquity: Maybe<number>;
  bvps: Maybe<number>;
  tbvps: Maybe<number>;
  priceToBook: Maybe<number>;
  priceToTangibleBook: Maybe<number>;
  /** Five-year averages, for context and the default sustainable return. */
  avgRoe: number | null;
  avgRote: number | null;
  basisLabel: string;
  /** (ROE − g) ÷ (cost of equity − g). */
  justifiedMultiple: Maybe<number>;
  /** Justified multiple × book (or tangible book) per share. */
  impliedValue: Maybe<number>;
  /** The return on equity the current price implies: g + multiple × (cost of equity − g). */
  impliedRoe: Maybe<number>;
  /**
   * Insurers: latest year's net income less investment gains (taxed at 21%), per share.
   * GAAP earnings swing with the value of the investment portfolio, so this is the steadier figure.
   */
  earningsExGains: Maybe<{ perShare: number; label: string; pe: number | null }>;
}

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const ratio = (a: Fig | null | undefined, b: number | null | undefined) => (a && b && b !== 0 ? a.value / b : null);

/** Year-by-year ratios for a bank or insurer. */
export function finYears(ds: Dataset): FinYearView[] {
  const ys = ds.fin?.years ?? [];
  const common = (y: FinYear) => (y.equity ? y.equity.value - (y.preferred?.value ?? 0) : null);
  const tangible = (y: FinYear) => {
    const c = common(y);
    return c === null ? null : c - (y.goodwill?.value ?? 0) - (y.intangibles?.value ?? 0);
  };
  const mean = (a: number | null, b: number | null) => (a !== null && b !== null ? (a + b) / 2 : (b ?? a));
  return ys.map((y, i) => {
    const prev = i > 0 ? ys[i - 1] : null;
    const ni = y.netIncomeCommon ?? y.netIncome;
    const avgCommon = mean(prev ? common(prev) : null, common(y));
    const avgTangible = mean(prev ? tangible(prev) : null, tangible(y));
    const avgLoans = mean(prev?.loans?.value ?? null, y.loans?.value ?? null);
    const revenue = y.netInterestIncome && y.nonInterestIncome ? y.netInterestIncome.value + y.nonInterestIncome.value : null;
    return {
      label: y.label,
      roe: ratio(ni, avgCommon),
      rote: ratio(ni, avgTangible),
      costOfRisk: ratio(y.provisions, avgLoans),
      efficiency: ratio(y.nonInterestExpense, revenue),
      loansToDeposits: y.loans && y.deposits ? y.loans.value / y.deposits.value : null,
      equityToAssets: y.equity && y.totalAssets ? y.equity.value / y.totalAssets.value : null,
      lossRatio: ratio(y.claims, y.premiumsEarned?.value),
      netIncomeExGains: y.netIncome && y.investmentGains ? y.netIncome.value - y.investmentGains.value * (1 - 0.21) : null,
      row: y,
    };
  });
}

function bookPerShare(ds: Dataset): { bvps: number | null; tbvps: number | null; common: number | null; tangible: number | null } {
  const l = ds.fin?.latest;
  const shares = ds.shares.coverPage?.value ?? ds.shares.latestDiluted?.value ?? null;
  const common = l?.equity ? l.equity.value - (l.preferred?.value ?? 0) : null;
  const tangible = common === null ? null : common - (l?.goodwill?.value ?? 0) - (l?.intangibles?.value ?? 0);
  return { common, tangible, bvps: common !== null && shares ? common / shares : null, tbvps: tangible !== null && shares ? tangible / shares : null };
}

export function defaultFinAssumptions(ds: Dataset): FinAssumptions | undefined {
  if (!ds.route.financial) return undefined;
  const ys = lastN(finYears(ds), 5);
  const tangible = ds.route.financial === 'bank';
  const hist = avg(ys.map((y) => (tangible ? y.rote : y.roe)));
  const roe = hist === null ? 0.12 : Math.round(Math.min(Math.max(hist, 0), 0.3) * 200) / 200;
  return { roe, growth: 0.03, costOfEquity: 0.1, tangible };
}

export interface Line {
  label: string;
  value: number | null;
  kind: 'reported' | 'calculated' | 'assumption';
  fig?: Fig | null;
  note?: string;
}

export type Maybe<T> = { ok: true; value: T } | { ok: false; reason: string };

const ok = <T,>(value: T): Maybe<T> => ({ ok: true, value });
const no = <T,>(reason: string): Maybe<T> => ({ ok: false, reason });

export function lastN<T>(arr: T[], n: number) {
  return arr.slice(Math.max(0, arr.length - n));
}

/** Revenue CAGR over up to three years, for default growth. */
export function revenueCagr(ds: Dataset, years = 3): number | null {
  const rows = ds.annual.filter((a) => a.revenue);
  if (rows.length < 2) return null;
  const n = Math.min(years, rows.length - 1);
  const from = rows.at(-1 - n)!.revenue!.value;
  const to = rows.at(-1)!.revenue!.value;
  return from > 0 && to > 0 ? (to / from) ** (1 / n) - 1 : null;
}

export function effectiveTaxRate(ds: Dataset): number | null {
  const rows = lastN(ds.annual.filter((a) => a.incomeTax && a.pretaxIncome && a.pretaxIncome.value > 0), 3);
  if (!rows.length) return null;
  const tax = rows.reduce((t, a) => t + a.incomeTax!.value, 0);
  const pti = rows.reduce((t, a) => t + a.pretaxIncome!.value, 0);
  const r = tax / pti;
  return r >= 0 && r < 0.5 ? r : null;
}

export function defaultAssumptions(ds: Dataset): Assumptions {
  const g = revenueCagr(ds);
  const initialGrowth = g === null ? 0.05 : Math.round(Math.min(Math.max(g, 0), 0.15) * 200) / 200;
  const tax = effectiveTaxRate(ds) ?? 0.21;
  const last = ds.annual.at(-1);
  const price = ds.price.price;
  const eps = last?.epsDiluted?.value ?? null;
  const pe = price && eps && eps > 0 ? price / eps : null;
  const baseMultiple = pe ? Math.round(Math.min(Math.max(pe, 8), 35)) : 18;
  const payout =
    last?.dividendsPaid && last.netIncome && last.netIncome.value > 0
      ? Math.round(Math.min(Math.max(last.dividendsPaid.value / last.netIncome.value, 0), 1) * 100) / 100
      : 0;
  const fin = defaultFinAssumptions(ds);
  let scenarioMetric: ScenarioMetric = 'eps';
  let scenarios: Assumptions['scenarios'] = {
    bear: { growth: Math.round((initialGrowth / 3) * 200) / 200, exitMultiple: Math.round(baseMultiple * 0.6), payoutRatio: payout, narrative: '' },
    base: { growth: initialGrowth, exitMultiple: baseMultiple, payoutRatio: payout, narrative: '' },
    bull: { growth: initialGrowth + 0.03, exitMultiple: Math.round(baseMultiple * 1.1), payoutRatio: payout, narrative: '' },
  };
  if (fin) {
    // Book value grows by what is earned and kept: ROE × (1 − payout). The exit multiple
    // starts from today's price to book.
    const b = bookPerShare(ds);
    const basis = fin.tangible ? b.tbvps : b.bvps;
    const pb = price && basis && basis > 0 ? price / basis : null;
    const baseMult = pb ? Math.round(Math.min(Math.max(pb, 0.5), 4) * 10) / 10 : 1.5;
    // Book value per share grows by earnings kept, less what buybacks above book cost:
    // g = ROE × (1 − dividend payout − buyback payout × (1 − 1 ÷ price-to-book)).
    const recent = lastN(ds.annual.filter((y) => y.netIncome && y.netIncome.value > 0), 3);
    const ni = recent.reduce((t, y) => t + y.netIncome!.value, 0);
    const bb = ni > 0 ? Math.min(recent.reduce((t, y) => t + (y.buybacks?.value ?? 0), 0) / ni, 1) : 0;
    const drag = pb && pb > 1 ? bb * (1 - 1 / pb) : 0;
    const g = Math.round(Math.max(fin.roe * (1 - payout - drag), 0) * 200) / 200;
    scenarioMetric = 'bvps';
    scenarios = {
      bear: { growth: Math.round((g / 2) * 200) / 200, exitMultiple: Math.round(baseMult * 0.7 * 10) / 10, payoutRatio: payout, narrative: '' },
      base: { growth: g, exitMultiple: baseMult, payoutRatio: payout, narrative: '' },
      bull: { growth: g + 0.02, exitMultiple: Math.round(baseMult * 1.15 * 10) / 10, payoutRatio: payout, narrative: '' },
    };
  }
  return {
    cashFlowPeriod: 'ttm',
    customBaseCashFlow: null,
    customBaseNote: '',
    capexBasis: 'reported',
    deductSbc: false,
    deductFinanceLeaseAssets: false,
    unleverInterest: true,
    includeFinanceLeases: true,
    includeOperatingLeases: false,
    includeLongTermInvestments: false,
    waccMode: 'direct',
    wacc: 0.09,
    costOfEquity: 0.095,
    preTaxCostOfDebt: 0.05,
    taxRate: Math.round(tax * 1000) / 1000,
    initialGrowth,
    terminalGrowth: 0.025,
    years: 10,
    epsPeriod: 'ttm',
    adjustments: proposedAdjustments(ds, tax),
    horizonYears: 5,
    // Placeholders, visibly marked as unreviewed. The bear case is deliberately adverse:
    // a third of base growth at 60% of the base multiple (for banks and insurers, half
    // the book growth at 70% of today's price to book).
    scenarioMetric,
    scenarios,
    requiredReturn: 0.1,
    entryPrice: price ?? null,
    manualPrice: null,
    reviewed: { cashFlow: false, dcf: false, scenarios: false, earnings: false },
    ...(fin ? { fin } : {}),
  };
}

/**
 * Adjustments the code proposes from the filings. A charge that appears in three or
 * more of the last five years is not proposed as an add-back: that would be treating
 * a recurring cost as one-off. Removing a gain can only lower earnings, so gains are
 * proposed regardless. Nothing proposed here is applied until a person accepts it.
 */
export function proposedAdjustments(ds: Dataset, taxRate: number): Adjustment[] {
  const out: Adjustment[] = [];
  const last = ds.annual.at(-1);
  if (!last) return out;
  for (const u of ds.unusual) {
    const latest = u.byYear.at(-1);
    if (!latest?.fig || latest.fig.value === 0 || latest.label !== last.label) continue;
    const isCharge = u.chargeSign === 1;
    // For a gain item, the tag's positive value is a gain (reduces working EPS when removed).
    const preTax = isCharge ? latest.fig.value : -latest.fig.value;
    const recurring = u.recurrence.present >= 3;
    if (isCharge && recurring) continue;
    out.push({
      id: `filings-${u.id}-${latest.label}`,
      label: `${u.label} (${latest.label})`,
      preTaxAmount: preTax,
      taxRate,
      rationale: isCharge
        ? `${u.note} Present in ${u.recurrence.present} of the last ${u.recurrence.of} years. Proposed as an add-back only because it does not recur; confirm from the filing note before accepting.`
        : `${u.note} Present in ${u.recurrence.present} of the last ${u.recurrence.of} years. Removing ${preTax < 0 ? 'a gain lowers' : 'a loss raises'} working EPS. Tax effect uses the effective rate as an approximation.`,
      status: 'proposed',
      origin: 'filings',
      period: latest.label,
      sourceUrl: latest.fig.src.url,
      sourceLabel: `${latest.fig.src.tag}, ${latest.fig.src.form} filed ${latest.fig.src.filed}`,
    });
  }
  return out;
}

export interface Analysis {
  price: Maybe<{ value: number; source: string; asOf: string | null; manual: boolean }>;
  shares: Maybe<{ value: number; fig: Fig; label: string }>;
  marketShares: Maybe<{ value: number; fig: Fig; label: string }>;
  earnings: {
    reportedEps: Maybe<{ value: number; period: string; fig?: Fig | null; note: string }>;
    working: Maybe<ReturnType<typeof workingEps>>;
    proposedEffects: { id: string; perShare: number }[];
  };
  cashFlow: {
    lines: Line[];
    leveredFcf: Maybe<number>;
    base: Maybe<number>;
    period: string;
    includes: string[];
    excludes: string[];
  };
  netDebt: { lines: Line[]; value: Maybe<number>; asOf: string | null };
  market: { marketCap: Maybe<number>; marketEv: Maybe<number> };
  multiples: { label: string; value: Maybe<number>; note: string }[];
  wacc: Maybe<{ wacc: number; detail?: ReturnType<typeof buildWacc> }>;
  dcf: Maybe<DcfResult>;
  dcfInputs: DcfInputs | null;
  sensitivity: SensitivityGrid | null;
  reverse: { atPrice: Maybe<number>; atEntry: Maybe<number> };
  financial: FinancialAnalysis | null;
  scenarios: {
    metricLabel: string;
    startMetric: Maybe<number>;
    cases: Record<CaseName, {
      exitPrice: Maybe<number>;
      exitMetric: Maybe<number>;
      dividends: Maybe<number>;
      returnAtPrice: Maybe<number>;
      returnAtEntry: Maybe<number>;
      multipleAtEntry: Maybe<number>;
    }>;
  };
}

function sum(lines: Line[]): number | null {
  if (lines.some((l) => l.value === null)) return null;
  return lines.reduce((t, l) => t + (l.value ?? 0), 0);
}

export function analyse(ds: Dataset, a: Assumptions): Analysis {
  const last = ds.annual.at(-1);

  // ---------- price
  const price: Analysis['price'] = a.manualPrice
    ? ok({ value: a.manualPrice.value, source: `Entered manually: ${a.manualPrice.note || 'no note'}`, asOf: a.manualPrice.enteredAt, manual: true })
    : ds.price.price !== null
      ? ok({ value: ds.price.price, source: ds.price.provider, asOf: ds.price.asOf, manual: false })
      : no(`No current price (${ds.price.error ?? 'provider returned none'}). Enter one manually to enable price-dependent figures.`);
  const px = price.ok ? price.value.value : null;

  // ---------- shares
  const shares: Analysis['shares'] = ds.shares.latestDiluted
    ? ok({ value: ds.shares.latestDiluted.value, fig: ds.shares.latestDiluted, label: `Diluted weighted-average shares, period to ${ds.shares.latestDiluted.src.end}` })
    : ds.shares.coverPage
      ? ok({ value: ds.shares.coverPage.value, fig: ds.shares.coverPage, label: `Shares outstanding at ${ds.shares.coverPage.src.end} (cover page; no diluted count reported)` })
      : no('No share count is reported.');
  const marketShares: Analysis['marketShares'] = ds.shares.coverPage
    ? ok({ value: ds.shares.coverPage.value, fig: ds.shares.coverPage, label: `Shares outstanding at ${ds.shares.coverPage.src.end} (cover page)` })
    : shares;
  const nShares = shares.ok ? shares.value.value : null;

  // ---------- earnings
  let reportedEps: Analysis['earnings']['reportedEps'];
  if (a.epsPeriod === 'fy' || ds.ttm.netIncome.method !== 'annual-plus-ytd') {
    reportedEps = last?.epsDiluted
      ? ok({
          value: last.epsDiluted.value,
          period: last.label,
          fig: last.epsDiluted,
          note:
            a.epsPeriod === 'ttm'
              ? `${ds.ttm.netIncome.explanation} Reported diluted EPS for ${last.label} is used.`
              : `Reported diluted EPS for ${last.label}.`,
        })
      : no('No diluted EPS is reported for the latest fiscal year.');
  } else {
    const ni = ds.ttm.netIncome.value;
    reportedEps =
      ni !== null && nShares
        ? ok({
            value: ni / nShares,
            period: `TTM to ${ds.ttm.netIncome.through}`,
            note: `Calculated: trailing net income (${ds.ttm.netIncome.explanation}) ÷ latest diluted shares. Approximates reported EPS; it does not adjust for preferred dividends or participating securities.`,
          })
        : no('Trailing net income or share count unavailable.');
  }
  const working: Analysis['earnings']['working'] =
    reportedEps.ok && nShares ? ok(workingEps(reportedEps.value.value, a.adjustments, nShares)) : no(reportedEps.ok ? 'No share count.' : reportedEps.reason);
  const proposedEffects = nShares ? a.adjustments.map((x) => ({ id: x.id, perShare: adjustmentPerShare(x, nShares) })) : [];

  // ---------- cash flow basis
  const periodFig = (key: 'ocf' | 'capex' | 'sbc' | 'financeLeaseAssetsObtained' | 'dAndA'): { value: number | null; label: string; fig?: Fig | null; note?: string } => {
    if (a.cashFlowPeriod === 'fy') return { value: last?.[key]?.value ?? null, label: last?.label ?? 'FY', fig: last?.[key] ?? null };
    if (a.cashFlowPeriod === 'avg3') {
      const rows = lastN(ds.annual, 3);
      if (rows.some((r) => !r[key])) return { value: null, label: '3-year average', note: 'Not reported in all three years.' };
      return { value: rows.reduce((t, r) => t + r[key]!.value, 0) / rows.length, label: `average ${rows[0].label}–${rows.at(-1)!.label}`, note: 'Calculated: simple average of three fiscal years.' };
    }
    const t = ds.ttm[key];
    return { value: t.value, label: t.method === 'annual-plus-ytd' ? `TTM to ${t.through}` : t.method === 'unavailable' ? 'unavailable' : `TTM = ${last?.label}`, note: t.explanation, fig: t.parts?.annual };
  };

  const cfLines: Line[] = [];
  const includes: string[] = [];
  const excludes: string[] = [];
  let period = '';
  let leveredFcf: Maybe<number>;
  if (a.cashFlowPeriod === 'custom') {
    leveredFcf = a.customBaseCashFlow !== null ? ok(a.customBaseCashFlow) : no('No custom starting cash flow entered.');
    cfLines.push({ label: 'Custom starting free cash flow', value: a.customBaseCashFlow, kind: 'assumption', note: a.customBaseNote || 'No rationale recorded.' });
    period = 'custom';
    includes.push('Whatever the custom figure represents - see its note.');
  } else {
    const ocf = periodFig('ocf');
    period = ocf.label;
    cfLines.push({ label: `Operating cash flow (${ocf.label})`, value: ocf.value, kind: a.cashFlowPeriod === 'avg3' || ocf.fig === undefined ? 'calculated' : 'reported', fig: ocf.fig, note: ocf.note });
    if (a.capexBasis === 'reported') {
      const cx = periodFig('capex');
      cfLines.push({ label: `Less: cash capital expenditure (${cx.label})`, value: cx.value === null ? null : -Math.abs(cx.value), kind: 'reported', fig: cx.fig, note: cx.note });
      includes.push('Cash capital expenditure (purchases of property and equipment), growth and maintenance alike.');
    } else {
      const da = periodFig('dAndA');
      cfLines.push({
        label: `Less: depreciation & amortisation as a maintenance-capex proxy (${da.label})`,
        value: da.value === null ? null : -Math.abs(da.value),
        kind: 'assumption',
        fig: da.fig,
        note: 'Analyst assumption: treats spending above D&A as growth investment that the growth rate is expected to reward. This removes the cost of growth from the starting point, so the growth assumption must be consistent with it.',
      });
      excludes.push('Capital spending above depreciation - treated as growth investment (an assumption, not a reported figure).');
    }
    if (a.deductFinanceLeaseAssets) {
      const fl = periodFig('financeLeaseAssetsObtained');
      cfLines.push({ label: `Less: assets obtained under new finance leases (${fl.label})`, value: fl.value === null ? 0 : -fl.value, kind: 'reported', fig: fl.fig, note: fl.value === null ? 'Not reported; treated as zero.' : 'Investment financed by leases rather than cash capex.' });
      includes.push('Investment made through new finance leases.');
    } else {
      excludes.push('Assets acquired through new finance leases (non-cash investment not in capex).');
    }
    if (a.deductSbc) {
      const s = periodFig('sbc');
      cfLines.push({ label: `Less: stock-based compensation (${s.label})`, value: s.value === null ? 0 : -s.value, kind: 'reported', fig: s.fig, note: 'Treats share-based pay as a cash-equivalent cost.' });
      includes.push('Stock-based compensation as a cost.');
    } else {
      excludes.push('Stock-based compensation (added back within operating cash flow; its cost appears as dilution).');
    }
    leveredFcf = sum(cfLines) === null ? no('A component of the cash-flow basis is not reported for this period.') : ok(sum(cfLines)!);
    excludes.push('Acquisitions, dividends, buybacks and debt flows.');
  }

  // Unlevering: US GAAP operating cash flow is after interest paid and received. To
  // discount at WACC and then subtract net debt, interest must be put back.
  if (a.unleverInterest && a.cashFlowPeriod !== 'custom') {
    const ie = last?.interestExpense?.value ?? null;
    const ii = last?.interestIncome?.value ?? null;
    const net = (ie ?? 0) - (ii ?? 0);
    const adj = net * (1 - a.taxRate);
    cfLines.push({
      label: `Add: after-tax net interest (${last?.label ?? 'FY'} interest expense − interest income, × (1 − ${(a.taxRate * 100).toFixed(1)}%))`,
      value: ie === null && ii === null ? 0 : adj,
      kind: 'calculated',
      fig: last?.interestExpense ?? last?.interestIncome ?? null,
      note:
        ie === null && ii === null
          ? 'No interest expense or income is tagged; no adjustment made.'
          : `Interest expense ${ie === null ? 'not tagged' : (ie / 1e9).toFixed(2) + 'bn'}; interest income ${ii === null ? 'not tagged' : (ii / 1e9).toFixed(2) + 'bn'}${last?.interestIncome?.src.tag === 'InvestmentIncomeNet' ? ' (tag includes dividends and gains - approximate)' : ''}. Uses the latest fiscal year for all periods.`,
    });
    includes.push('Converted to a cash flow before interest (unlevered), so it can be discounted at WACC.');
  } else if (a.cashFlowPeriod !== 'custom') {
    excludes.push('No unlevering: interest is left in. Discounting this at WACC and also subtracting debt double-counts debt - use with care.');
  }
  const base = a.cashFlowPeriod === 'custom' ? leveredFcf : sum(cfLines) === null ? no<number>('A component of the cash-flow basis is unavailable.') : ok(sum(cfLines)!);

  // ---------- net debt
  const b = ds.balance;
  const bLine = (label: string, fig: Fig | null, sign: 1 | -1, include = true): Line | null =>
    include ? { label, value: fig ? sign * fig.value : null, kind: 'reported', fig, note: fig ? undefined : 'Not reported at this date; treated as zero.' } : null;
  const ndLines = [
    bLine('Short-term debt and current maturities', b.shortTermDebt, 1),
    bLine('Long-term debt', b.longTermDebt, 1),
    bLine('Finance lease liabilities', b.financeLeaseLiabilities, 1, a.includeFinanceLeases),
    bLine('Operating lease liabilities', b.operatingLeaseLiabilities, 1, a.includeOperatingLeases),
    bLine('Less: cash and equivalents', b.cash, -1),
    bLine('Less: short-term investments', b.shortTermInvestments, -1),
    bLine('Less: long-term investments', b.longTermInvestments, -1, a.includeLongTermInvestments),
  ].filter((l): l is Line => !!l);
  // Missing lines count as zero but are labelled; the whole is unavailable only if
  // nothing at all is reported.
  const netDebt: Maybe<number> = b.asOf ? ok(ndLines.reduce((t, l) => t + (l.value ?? 0), 0)) : no('No balance sheet could be read.');

  // ---------- market values
  const mShares = marketShares.ok ? marketShares.value.value : null;
  const marketCap: Maybe<number> = px && mShares ? ok(px * mShares) : no(!px ? 'No price.' : 'No share count.');
  const marketEv: Maybe<number> = marketCap.ok && netDebt.ok ? ok(marketCap.value + netDebt.value) : no('Needs market capitalisation and net debt.');

  // ---------- multiples
  const lastFcf = last?.ocf && last.capex ? last.ocf.value - last.capex.value : null;
  const multiples: Analysis['multiples'] = [
    { label: 'Price / reported EPS', value: px && reportedEps.ok && reportedEps.value.value > 0 ? ok(px / reportedEps.value.value) : no('Needs a price and positive EPS.'), note: reportedEps.ok ? reportedEps.value.period : '' },
    { label: 'Price / working EPS', value: px && working.ok && working.value.workingEps > 0 ? ok(px / working.value.workingEps) : no('Needs a price and positive working EPS.'), note: 'After accepted adjustments only' },
    { label: 'Market cap / FCF (OCF − capex)', value: marketCap.ok && lastFcf && lastFcf > 0 ? ok(marketCap.value / lastFcf) : no('Needs market cap and positive FCF.'), note: last?.label ?? '' },
    { label: 'FCF yield on market cap', value: marketCap.ok && lastFcf !== null ? ok(lastFcf / marketCap.value) : no('Needs market cap and FCF.'), note: last?.label ?? '' },
    { label: 'Market EV / modelled starting cash flow', value: marketEv.ok && base.ok && base.value > 0 ? ok(marketEv.value / base.value) : no('Needs market EV and a positive starting cash flow.'), note: period },
    { label: 'Market EV / revenue', value: marketEv.ok && ds.ttm.revenue.value ? ok(marketEv.value / ds.ttm.revenue.value) : no('Needs market EV and revenue.'), note: ds.ttm.revenue.method === 'annual-plus-ytd' ? `TTM to ${ds.ttm.revenue.through}` : (last?.label ?? '') },
  ];

  // ---------- WACC
  let wacc: Analysis['wacc'];
  if (a.waccMode === 'build') {
    const debt = (b.shortTermDebt?.value ?? 0) + (b.longTermDebt?.value ?? 0) + (a.includeFinanceLeases ? (b.financeLeaseLiabilities?.value ?? 0) : 0);
    const built = buildWacc({ costOfEquity: a.costOfEquity, preTaxCostOfDebt: a.preTaxCostOfDebt, taxRate: a.taxRate, marketCap: marketCap.ok ? marketCap.value : NaN, debt });
    wacc = built.ok ? ok({ wacc: built.wacc, detail: built }) : no(built.reason);
  } else {
    wacc = ok({ wacc: a.wacc });
  }

  // ---------- DCF
  let dcf: Analysis['dcf'] = no('Unavailable.');
  let dcfInputs: DcfInputs | null = null;
  let grid: SensitivityGrid | null = null;
  const reverse: Analysis['reverse'] = { atPrice: no('Unavailable.'), atEntry: no('Unavailable.') };
  if (!ds.route.supported) {
    dcf = no(`Not applied: ${ds.route.label}. ${ds.route.reason}`);
  } else if (ds.route.financial) {
    dcf = no(`Not used for ${ds.route.financial === 'bank' ? 'banks' : 'insurers'}: cash flow and debt don’t describe the business. See price to book instead.`);
  } else if (!base.ok) dcf = no(base.reason);
  else if (!netDebt.ok) dcf = no(netDebt.reason);
  else if (!nShares) dcf = no('No share count.');
  else if (!wacc.ok) dcf = no(wacc.reason);
  else {
    dcfInputs = { baseCashFlow: base.value, initialGrowth: a.initialGrowth, terminalGrowth: a.terminalGrowth, wacc: wacc.value.wacc, years: a.years, netDebt: netDebt.value, shares: nShares };
    const r = runDcf(dcfInputs);
    dcf = r.ok ? ok(r) : no(r.reason);
    if (r.ok) {
      grid = sensitivity(dcfInputs);
      const { initialGrowth: _ignored, ...rest } = dcfInputs;
      void _ignored;
      if (px) {
        const ig = impliedInitialGrowth(px, rest);
        reverse.atPrice = ig.ok ? ok(ig.growth) : no(ig.reason);
      } else reverse.atPrice = no('No price.');
      if (a.entryPrice) {
        const ie = impliedInitialGrowth(a.entryPrice, rest);
        reverse.atEntry = ie.ok ? ok(ie.growth) : no(ie.reason);
      } else reverse.atEntry = no('No entry price entered.');
    }
  }

  // ---------- banks and insurers
  let financial: FinancialAnalysis | null = null;
  const fa = a.fin ?? defaultFinAssumptions(ds);
  if (ds.route.financial && ds.fin && fa) {
    const years = finYears(ds);
    const b = bookPerShare(ds);
    const noShares = 'No share count, so per-share book value cannot be worked out.';
    const bvps: Maybe<number> = b.bvps !== null ? ok(b.bvps) : no(b.common === null ? 'No shareholders’ equity reported.' : noShares);
    const tbvps: Maybe<number> = b.tbvps !== null ? ok(b.tbvps) : no(b.tangible === null ? 'No shareholders’ equity reported.' : noShares);
    const basis = fa.tangible ? tbvps : bvps;
    const multipleNow: Maybe<number> = px && basis.ok && basis.value > 0 ? ok(px / basis.value) : no(!px ? 'No price.' : basis.ok ? 'Book value is not positive.' : basis.reason);
    const justified: Maybe<number> =
      fa.costOfEquity <= fa.growth ? no('The cost of equity must be above the growth rate.') : ok((fa.roe - fa.growth) / (fa.costOfEquity - fa.growth));
    const last5 = lastN(years, 5);
    financial = {
      kind: ds.route.financial,
      years,
      latestAsOf: ds.fin.latest.asOf,
      commonEquity: b.common !== null ? ok(b.common) : no('No shareholders’ equity reported.'),
      tangibleCommonEquity: b.tangible !== null ? ok(b.tangible) : no('No shareholders’ equity reported.'),
      bvps,
      tbvps,
      priceToBook: px && bvps.ok && bvps.value > 0 ? ok(px / bvps.value) : no(!px ? 'No price.' : bvps.ok ? 'Book value is not positive.' : bvps.reason),
      priceToTangibleBook: px && tbvps.ok && tbvps.value > 0 ? ok(px / tbvps.value) : no(!px ? 'No price.' : tbvps.ok ? 'Tangible book value is not positive.' : tbvps.reason),
      avgRoe: avg(last5.map((y) => y.roe)),
      avgRote: avg(last5.map((y) => y.rote)),
      basisLabel: fa.tangible ? 'tangible book value per share' : 'book value per share',
      justifiedMultiple: justified,
      impliedValue: justified.ok && basis.ok ? ok(justified.value * basis.value) : no(justified.ok ? (basis.ok ? '' : basis.reason) : justified.reason),
      impliedRoe: multipleNow.ok ? ok(fa.growth + multipleNow.value * (fa.costOfEquity - fa.growth)) : no(multipleNow.reason),
      earningsExGains: (() => {
        const y = years.at(-1);
        const shares = ds.shares.coverPage?.value ?? ds.shares.latestDiluted?.value ?? null;
        if (ds.route.financial !== 'insurer') return no('Insurers only.');
        if (!y || y.netIncomeExGains === null) return no('No investment gains reported separately.');
        if (!shares) return no(noShares);
        const ps = y.netIncomeExGains / shares;
        return ok({ perShare: ps, label: y.label, pe: px && ps > 0 ? px / ps : null });
      })(),
    };
  }

  // ---------- scenarios
  let startMetric: Maybe<number>;
  let metricLabel: string;
  if (a.scenarioMetric === 'bvps') {
    const basisFin = financial ? (fa?.tangible ? financial.tbvps : financial.bvps) : null;
    metricLabel = fa?.tangible ? 'tangible book value per share' : 'book value per share';
    startMetric = basisFin ?? no('Book value is used for banks and insurers only.');
  } else if (a.scenarioMetric === 'eps') {
    metricLabel = 'working EPS';
    startMetric = working.ok ? ok(working.value.workingEps) : no(working.reason);
  } else {
    metricLabel = 'free cash flow per share (OCF − capex)';
    startMetric = leveredFcf.ok && nShares ? ok(leveredFcf.value / nShares) : no('Needs free cash flow and a share count.');
  }
  const cases = {} as Analysis['scenarios']['cases'];
  for (const c of ['bear', 'base', 'bull'] as CaseName[]) {
    const s = a.scenarios[c];
    if (!ds.route.supported) {
      const reason = `Not applied: ${ds.route.label}.`;
      cases[c] = { exitPrice: no(reason), exitMetric: no(reason), dividends: no(reason), returnAtPrice: no(reason), returnAtEntry: no(reason), multipleAtEntry: no(reason) };
      continue;
    }
    if (!startMetric.ok) {
      cases[c] = { exitPrice: no(startMetric.reason), exitMetric: no(startMetric.reason), dividends: no(startMetric.reason), returnAtPrice: no(startMetric.reason), returnAtEntry: no(startMetric.reason), multipleAtEntry: no(startMetric.reason) };
      continue;
    }
    if (startMetric.value <= 0) {
      const reason = `Starting ${metricLabel} is not positive, so a multiple-based exit cannot be set. Assess the path to profitability instead.`;
      cases[c] = { exitPrice: no(reason), exitMetric: no(reason), dividends: no(reason), returnAtPrice: no(reason), returnAtEntry: no(reason), multipleAtEntry: no(reason) };
      continue;
    }
    // On book value, dividends are a share of earnings (book × ROE), not of book itself.
    const payoutOnMetric = a.scenarioMetric === 'bvps' ? Math.min(1, Math.max(0, (fa?.roe ?? 0) * s.payoutRatio)) : s.payoutRatio;
    const r = projectScenario({ startMetric: startMetric.value, growth: s.growth, exitMultiple: s.exitMultiple, payoutRatio: payoutOnMetric, years: a.horizonYears });
    if (!r.ok) {
      cases[c] = { exitPrice: no(r.reason), exitMetric: no(r.reason), dividends: no(r.reason), returnAtPrice: no(r.reason), returnAtEntry: no(r.reason), multipleAtEntry: no(r.reason) };
      continue;
    }
    const atP = px ? annualisedReturn(px, r) : null;
    const atE = a.entryPrice ? annualisedReturn(a.entryPrice, r) : null;
    cases[c] = {
      exitPrice: ok(r.exitPrice),
      exitMetric: ok(r.exitMetric),
      dividends: ok(r.totalDividends),
      returnAtPrice: atP ? (atP.ok ? ok(atP.irr) : no(atP.reason)) : no('No current price.'),
      returnAtEntry: atE ? (atE.ok ? ok(atE.irr) : no(atE.reason)) : no('No entry price entered.'),
      multipleAtEntry: atE ? (atE.ok ? ok(atE.multiple) : no(atE.reason)) : no('No entry price entered.'),
    };
  }

  return {
    price,
    shares,
    marketShares,
    earnings: { reportedEps, working, proposedEffects },
    cashFlow: { lines: cfLines, leveredFcf, base, period, includes, excludes },
    netDebt: { lines: ndLines, value: netDebt, asOf: b.asOf },
    market: { marketCap, marketEv },
    multiples,
    wacc,
    dcf,
    dcfInputs,
    sensitivity: grid,
    reverse,
    financial,
    scenarios: { metricLabel, startMetric, cases },
  };
}
