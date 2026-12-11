// The Spidergram and the fair value bar on a company page.
//
// Every score is a count of plain checks that are shown next to the chart, so a reader can
// see exactly why an axis is long or short. A check we can't make (missing figure) counts
// as not passed and says so. The fair value is the Desk's own cash flow model (the same one
// the assessments use, with its default assumptions), not a forecast.

import type { Dataset } from '../dataset';
import type { Analysis } from './analysis';
import { impliedInitialGrowth, runDcf } from './dcf';

export interface Check {
  label: string;
  /** null: not enough data to tell. */
  pass: boolean | null;
  detail: string;
}

export interface Axis {
  key: 'value' | 'future' | 'past' | 'health' | 'dividends';
  label: string;
  score: number; // checks passed, 0 to 6
  checks: Check[];
}

/** Everything the page needs to rerun the model with someone's own numbers. */
export interface ModelInputs {
  price: number;
  /** Average free cash flow (operating cash flow less all capital spending). */
  fcfBase: number;
  /** Average operating cash flow less upkeep spending only; null when spending isn't far above depreciation. */
  ownerBase: number | null;
  basis: 'fcf' | 'owner';
  growth: number;
  terminal: number;
  discount: number;
  netDebt: number;
  shares: number;
  years: number;
}

export interface FairValue {
  price: number;
  fairValue: number;
  /** Low and high cases: slower growth and a higher discount rate, and the reverse. */
  low: number | null;
  high: number | null;
  /** price ÷ fair value − 1: negative means below fair value. */
  gap: number;
  /** "disagree" when the model and the market are far apart: the number is shown, not shouted. */
  verdict: 'undervalued' | 'about right' | 'overvalued' | 'disagree' | 'nofit';
  /** Year-1 growth (fading to the long-run rate) the current price assumes. */
  implied: number | null;
  assumptions: { label: string; value: string }[];
  /** Plain-English warnings about how well the model fits this company. */
  notes: string[];
  inputs: ModelInputs;
  /** Analysts' average 12-month target, for comparison. */
  target: number | null;
}

export interface Insight {
  axes: Axis[];
  fair: FairValue | null;
  /** Why there is no fair value, when there isn't. */
  fairNote: string | null;
}

export interface InsightInput {
  ds: Dataset;
  an: Analysis;
  pe: number | null;
  fwdPe: number | null;
  consensus: string | null;
  target: number | null;
  yieldPct: number | null; // e.g. 1.8 for 1.8%
  /** A share count from outside the filings (market value ÷ price), when they don't give one. */
  sharesHint?: { value: number; from: string } | null;
  /** How much the share price swings with the market (1 = in line). */
  beta?: number | null;
  /** Analysts' expected revenue growth next year. */
  revenueGrowthNext?: number | null;
}

const pc = (n: number, dp = 0) => `${(n * 100).toFixed(dp)}%`;
const x = (n: number) => `${n.toFixed(1)}×`;
const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
const big = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e12 ? `${(a / 1e12).toFixed(2)}tn` : a >= 1e9 ? `${(a / 1e9).toFixed(1)}bn` : `${(a / 1e6).toFixed(0)}m`;
  return `${n < 0 ? '−' : ''}$${s}`;
};
const check = (label: string, pass: boolean | null, detail: string): Check => ({ label, pass, detail: pass === null ? `Not enough data: ${detail}` : detail });
const cagr = (a: number | null | undefined, b: number | null | undefined, years: number) => (a && b && a > 0 && b > 0 && years > 0 ? (b / a) ** (1 / years) - 1 : null);

const TERMINAL = 0.03;
const YEARS = 10;
// Discount rate = risk-free rate + beta × equity risk premium (the usual CAPM recipe).
const RISK_FREE = 0.042;
const ERP = 0.045;

/** Discount rate from beta, damped towards 1 (one year of prices is noisy) and kept between 7% and 10%-ish. */
export function discountRate(beta: number | null | undefined): { rate: number; from: string } {
  if (typeof beta !== 'number' || !Number.isFinite(beta)) return { rate: 0.09, from: 'a standard 9% (no beta available)' };
  const adj = Math.min(Math.max(0.67 * beta + 0.33, 0.7), 1.3);
  const rate = Math.round((RISK_FREE + adj * ERP) * 400) / 400;
  return { rate, from: `4.2% risk-free + beta ${adj.toFixed(2)} × 4.5% market premium (beta ${beta.toFixed(2)}, damped towards 1)` };
}

const valueOf = (i: Omit<ModelInputs, 'price' | 'fcfBase' | 'ownerBase' | 'basis'> & { base: number }) => {
  const r = runDcf({ baseCashFlow: i.base, initialGrowth: i.growth, terminalGrowth: i.terminal, wacc: i.discount, years: i.years, netDebt: i.netDebt, shares: i.shares });
  return r.ok ? r.perShare : null;
};

/** Fair value per share for a set of inputs (used by the page's "try your own numbers"). */
export function modelValue(i: ModelInputs, base = i.basis === 'owner' && i.ownerBase ? i.ownerBase : i.fcfBase) {
  return valueOf({ ...i, base });
}

/** Year-1 growth that makes the model match the price, or null. */
export function impliedGrowth(i: ModelInputs, base = i.basis === 'owner' && i.ownerBase ? i.ownerBase : i.fcfBase): number | null {
  const r = impliedInitialGrowth(i.price, { baseCashFlow: base, terminalGrowth: i.terminal, wacc: i.discount, years: i.years, netDebt: i.netDebt, shares: i.shares });
  return r.ok ? r.growth : null;
}

/**
 * The Desk's fair value: a two-stage discounted cash flow, deliberately simple.
 * - Starting cash flow: the last three years' average free cash flow (operating cash flow
 *   less capital spending). When spending runs far above depreciation (a big build-out,
 *   like Amazon's data centres), only upkeep spending (depreciation) is taken off.
 * - Growth: analysts' revenue forecast for next year (else their earnings forecast, else
 *   three-year revenue growth), between 0% and 30%, fading to 3% by year ten.
 * - Discount rate from the company's beta (CAPM), net debt taken off, per share.
 * - Low and high cases, and the growth the current price implies.
 */
export function fairValue(
  ds: Dataset,
  an: Analysis,
  epsGrowth: number | null,
  sharesHint: { value: number; from: string } | null = null,
  extra: { beta?: number | null; revenueGrowthNext?: number | null; target?: number | null } = {},
): { fair: FairValue | null; note: string | null } {
  if (!an.price.ok) return { fair: null, note: 'There is no current share price to compare with. Check the listing on the company page.' };
  if (ds.route.financial)
    return { fair: null, note: `Cash flow models don't suit ${ds.route.financial === 'bank' ? 'banks' : 'insurers'}: their cash flow and debt are the business itself. Use price to book in an assessment instead.` };
  const i = an.dcfInputs;
  const yrs = ds.annual.slice(-3).filter((r) => r.ocf && r.capex);
  if (!yrs.length) return { fair: null, note: 'No cash flow figures (operating cash flow and capital spending) were found for the last three years. Re-reading the annual report usually fixes this.' };
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const fcfs = yrs.map((r) => r.ocf!.value - Math.abs(r.capex!.value));
  const fcfBase = avg(fcfs);
  const notes: string[] = [];

  // Big build-out? Compare spending with depreciation (the yearly wear on what's already built).
  const withDa = yrs.filter((r) => r.dAndA && r.dAndA.value > 0);
  const capexAvg = avg(yrs.map((r) => Math.abs(r.capex!.value)));
  const daAvg = withDa.length === yrs.length ? avg(withDa.map((r) => r.dAndA!.value)) : null;
  const ownerBase = daAvg && capexAvg > 1.3 * daAvg ? avg(yrs.map((r) => r.ocf!.value - Math.min(Math.abs(r.capex!.value), r.dAndA!.value))) : null;
  const basis: ModelInputs['basis'] = ownerBase && ownerBase > 0 ? 'owner' : 'fcf';
  const base = basis === 'owner' ? ownerBase! : fcfBase;
  if (basis === 'owner')
    notes.push(
      `Capital spending (${big(capexAvg)} a year) is far above depreciation (${big(daAvg!)}), so it's building for growth. Only upkeep spending is taken off; free cash flow alone (${big(fcfBase)}) would value it much lower.`,
    );
  if (base <= 0)
    return { fair: null, note: 'Cash flow has averaged below zero over the last three years, so a cash flow model gives no value. Common for young or loss-making companies; judge it on growth and the path to profit instead.' };
  const sorted = [...fcfs].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  if (fcfs.length === 3 && median > 0 && sorted[0] < 0.4 * median)
    notes.push(`One year's free cash flow (${yrs[fcfs.indexOf(sorted[0])].label}, ${big(sorted[0])}) is far below the others and pulls the average down. Check whether it was a one-off.`);

  const lastShares = ds.annual.at(-1)?.dilutedShares?.value ?? null;
  const shares = i?.shares ?? lastShares ?? sharesHint?.value ?? null;
  const sharesFrom = i?.shares ? 'diluted, from the filings' : lastShares ? `diluted, ${ds.annual.at(-1)!.label}` : sharesHint?.from ?? '';
  if (!shares) return { fair: null, note: "We don't have a share count for this company, so the value can't be put per share. Re-read the annual report (the diluted shares figure is in the earnings per share note), or enter it in the assessment." };
  const netDebt = i?.netDebt ?? (an.netDebt.value.ok ? an.netDebt.value.value : null);
  if (netDebt === null) return { fair: null, note: "We couldn't read the balance sheet (cash and borrowings), so the value can't be worked out. Re-read the annual report, or enter cash and borrowings in the assessment." };

  const d = discountRate(extra.beta);
  const last = ds.annual.at(-1);
  const back3 = ds.annual.at(-4);
  const rev3 = cagr(back3?.revenue?.value, last?.revenue?.value, 3);
  const [g0, growthFrom] =
    typeof extra.revenueGrowthNext === 'number'
      ? [extra.revenueGrowthNext, "analysts' revenue forecast for next year"]
      : epsGrowth !== null
        ? [epsGrowth, "analysts' earnings forecast for next year"]
        : rev3 !== null
          ? [rev3, 'revenue growth over the last three years']
          : [0.05, 'a default 5%'];
  const growth = Math.min(Math.max(g0, 0), 0.3);
  const inputs: ModelInputs = { price: an.price.value.value, fcfBase, ownerBase, basis, growth, terminal: TERMINAL, discount: d.rate, netDebt, shares, years: YEARS };
  const fv = valueOf({ ...inputs, base });
  if (fv === null) return { fair: null, note: 'The model could not be worked out with these figures.' };
  if (!(fv > 0)) return { fair: null, note: 'Net debt is larger than the value of all the future cash flows, so the model gives the shares no value. A warning sign in itself.' };
  const low = valueOf({ ...inputs, base, growth: growth * 0.6, discount: d.rate + 0.01 });
  const high = valueOf({ ...inputs, base, growth: Math.min(growth * 1.3 + 0.02, 0.4), discount: Math.max(d.rate - 0.01, TERMINAL + 0.02) });
  const price = inputs.price;
  const gap = price / fv - 1;
  const target = extra.target ?? null;
  const far = gap > 1 || gap < -0.6 || (target !== null && (fv < 0.5 * target || fv > 2 * target));
  const implied = impliedGrowth(inputs, base);
  // More than 3x apart either way: the number says more about the model than the company, so it isn't headlined.
  const nofit = fv > 3 * price || fv < price / 3;
  if (nofit)
    notes.push(
      `Our value (${'$'}${fv.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}) is more than three times ${fv > price ? 'above' : 'below'} the price, so the model doesn't fit this company well enough to show as a verdict. ${fv < price ? "Today's cash flow is small next to what the market expects later." : 'The cash flow figures may include money that is really part of the business, such as customer deposits or loans.'} The growth the price assumes is the more useful number here.`,
    );
  else if (far)
    notes.push(
      `Our value is a long way from ${target ? "both the price and analysts' targets" : 'the price'}. The market is assuming ${implied !== null ? `about ${pc(implied)} growth in year 1` : 'much faster growth'} where we assume ${pc(growth)}, or a lower risk. Treat the number as a sense check, not a verdict.`,
    );
  if (g0 > 0.3) notes.push(`Growth is capped at 30% a year; the forecast was ${pc(g0)}.`);
  const assumptions = [
    { label: basis === 'owner' ? `Starting cash flow: operating cash flow less upkeep spending (average of ${yrs.map((y) => y.label).join(', ')})` : `Starting free cash flow (average of ${yrs.map((y) => y.label).join(', ')})`, value: big(base) },
    { label: `Growth in year 1 (from ${growthFrom}${g0 !== growth ? `, ${pc(g0)} capped` : ''})`, value: pc(growth, 1) },
    { label: `Growth by year ${YEARS} and after`, value: pc(TERMINAL, 1) },
    { label: `Discount rate (${d.from})`, value: pc(d.rate, 2) },
    { label: netDebt < 0 ? 'Net cash (added)' : 'Net debt (taken off)', value: big(Math.abs(netDebt)) },
    { label: `Shares (${sharesFrom})`, value: `${(shares / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })}m` },
  ];
  return {
    fair: { price, fairValue: fv, low, high, gap, verdict: nofit ? 'nofit' : far ? 'disagree' : gap <= -0.2 ? 'undervalued' : gap >= 0.2 ? 'overvalued' : 'about right', implied, assumptions, notes, inputs, target },
    note: null,
  };
}

export function buildInsight({ ds, an, pe, fwdPe, consensus, target, yieldPct, sharesHint = null, beta = null, revenueGrowthNext = null }: InsightInput): Insight {
  const yrs = ds.annual;
  const last = yrs.at(-1);
  const prev = yrs.at(-2);
  const back3 = yrs.at(-4);
  const v = (f: { value: number } | null | undefined) => (f ? f.value : null);
  const price = an.price.ok ? an.price.value.value : null;
  const mcap = an.market.marketCap.ok ? an.market.marketCap.value : null;
  const epsGrowthEarly = pe !== null && fwdPe !== null && pe > 0 && fwdPe > 0 ? pe / fwdPe - 1 : null;
  const fv0 = fairValue(ds, an, epsGrowthEarly, sharesHint, { beta, revenueGrowthNext, target });
  const fair = fv0.fair;
  const note = fv0.note;
  const fcf = (r: typeof last) => (r && r.ocf && r.capex ? r.ocf.value - r.capex.value : null);

  // ---------- Value
  const fcfLast = fcf(last);
  const fcfYield = fcfLast !== null && mcap ? fcfLast / mcap : null;
  const upside = target && price ? target / price - 1 : null;
  const fits = fair !== null && fair.verdict !== 'nofit';
  const value: Check[] = [
    check('Below our fair value', fits ? fair.gap < 0 : null, !fair ? (note ?? 'no fair value') : !fits ? "our model doesn't fit this company" : `Price ${usd(fair.price)} against fair value ${usd(fair.fairValue)} (${fair.gap < 0 ? `${pc(-fair.gap)} below` : `${pc(fair.gap)} above`}).`),
    check('At least 20% below fair value', fits ? fair.gap <= -0.2 : null, fits ? `${fair.gap < 0 ? pc(-fair.gap) : '0%'} below; the margin of safety we look for is 20%.` : fair ? "our model doesn't fit this company" : 'no fair value'),
    check('P/E under 25×', pe !== null ? pe > 0 && pe < 25 : null, pe !== null ? `P/E on last year's earnings is ${pe > 0 ? x(pe) : 'negative (a loss)'}.` : 'no P/E'),
    check('Cheaper on next year’s earnings', pe !== null && fwdPe !== null ? fwdPe > 0 && fwdPe < pe : null, pe !== null && fwdPe !== null ? `Forward P/E ${x(fwdPe)} against ${x(pe)} trailing.` : 'no forward P/E'),
    check('Free cash flow yield of 4% or more', fcfYield !== null ? fcfYield >= 0.04 : null, fcfYield !== null ? `Last year's free cash flow is ${pc(fcfYield, 1)} of the market value.` : 'no free cash flow or market value'),
    check('Analyst target 20% or more above the price', upside !== null ? upside >= 0.2 : null, upside !== null ? `Average 12-month target ${usd(target!)}, ${upside >= 0 ? '+' : ''}${pc(upside)} from here.` : 'no analyst target'),
  ];

  // ---------- Future growth
  const epsGrowth = pe !== null && fwdPe !== null && pe > 0 && fwdPe > 0 ? pe / fwdPe - 1 : null;
  const revG = v(last?.revenue) && v(prev?.revenue) ? v(last?.revenue)! / v(prev?.revenue)! - 1 : null;
  const rev3 = cagr(v(back3?.revenue), v(last?.revenue), 3);
  const buy = consensus ? /buy/i.test(consensus) : null;
  const future: Check[] = [
    check('Earnings expected to grow next year', epsGrowth !== null ? epsGrowth > 0 : null, epsGrowth !== null ? `Analysts' estimate implies ${epsGrowth >= 0 ? '+' : ''}${pc(epsGrowth)} earnings per share.` : 'no analyst estimate'),
    check('Expected earnings growth over 10%', epsGrowth !== null ? epsGrowth > 0.1 : null, epsGrowth !== null ? `${pc(epsGrowth)} implied by trailing ÷ forward P/E.` : 'no analyst estimate'),
    check('Expected earnings growth over 20%', epsGrowth !== null ? epsGrowth > 0.2 : null, epsGrowth !== null ? `${pc(epsGrowth)}.` : 'no analyst estimate'),
    check('Analysts rate it a buy', buy, consensus ? `Consensus: ${consensus}.` : 'no analyst consensus'),
    check('Analyst target above the price', upside !== null ? upside > 0 : null, upside !== null ? `${upside >= 0 ? '+' : ''}${pc(upside)} to the average target.` : 'no analyst target'),
    check('Revenue growth speeding up', revG !== null && rev3 !== null ? revG > rev3 : null, revG !== null && rev3 !== null ? `Last year ${pc(revG, 1)} against ${pc(rev3, 1)} a year over three years.` : 'needs four years of revenue'),
  ];

  // ---------- Past performance
  const niG = v(last?.netIncome) !== null && v(prev?.netIncome) !== null && v(prev?.netIncome)! > 0 ? v(last?.netIncome)! / v(prev?.netIncome)! - 1 : null;
  const eps3 = cagr(v(back3?.epsDiluted), v(last?.epsDiluted), 3);
  const nm = (r: typeof last) => (v(r?.netIncome) !== null && v(r?.revenue) ? v(r?.netIncome)! / v(r?.revenue)! : null);
  const eq = v(ds.balance.equity);
  const roe = v(last?.netIncome) !== null && eq && eq > 0 ? v(last?.netIncome)! / eq : null;
  const past: Check[] = [
    check('Revenue grew last year', revG !== null ? revG > 0 : null, revG !== null ? `${revG >= 0 ? '+' : ''}${pc(revG, 1)} in ${last?.label}.` : 'needs two years of revenue'),
    check('Revenue up over 10% a year for three years', rev3 !== null ? rev3 > 0.1 : null, rev3 !== null ? `${pc(rev3, 1)} a year from ${back3?.label} to ${last?.label}.` : 'needs four years of revenue'),
    check('Profit grew last year', niG !== null ? niG > 0 : null, niG !== null ? `Net profit ${niG >= 0 ? '+' : ''}${pc(niG)} in ${last?.label}.` : 'needs two years of positive profit'),
    check('Earnings per share up over 10% a year for three years', eps3 !== null ? eps3 > 0.1 : null, eps3 !== null ? `${pc(eps3, 1)} a year.` : 'needs four years of positive EPS'),
    check('Profit margin higher than three years ago', nm(last) !== null && nm(back3) !== null ? nm(last)! > nm(back3)! : null, nm(last) !== null && nm(back3) !== null ? `Net margin ${pc(nm(last)!, 1)} against ${pc(nm(back3)!, 1)} in ${back3?.label}.` : 'needs four years of figures'),
    check('Return on equity over 15%', roe !== null ? roe > 0.15 : null, roe !== null ? `Net profit is ${pc(roe)} of shareholders' equity.` : 'no equity figure'),
  ];

  // ---------- Financial health
  const cash = (v(ds.balance.cash) ?? 0) + (v(ds.balance.shortTermInvestments) ?? 0);
  const debt = (v(ds.balance.shortTermDebt) ?? 0) + (v(ds.balance.longTermDebt) ?? 0);
  const haveBal = ds.balance.cash !== null;
  const ocfRun = yrs.slice(-3);
  const opInc = v(last?.operatingIncome);
  const intExp = v(last?.interestExpense);
  const health: Check[] = [
    check('More cash than debt', haveBal ? cash >= debt : null, haveBal ? `Cash and short-term investments ${big(cash)}, borrowings ${big(debt)}.` : 'no balance sheet'),
    check('Debt under 3 years of free cash flow', haveBal && fcfLast !== null ? debt === 0 || (fcfLast > 0 && debt / fcfLast < 3) : null, haveBal && fcfLast !== null ? (debt === 0 ? 'No borrowings.' : fcfLast > 0 ? `Borrowings are ${x(debt / fcfLast)} last year's free cash flow.` : 'Free cash flow was negative.') : 'no balance sheet or free cash flow'),
    check('Positive free cash flow', fcfLast !== null ? fcfLast > 0 : null, fcfLast !== null ? `${big(fcfLast)} in ${last?.label}.` : 'no cash flow figures'),
    check('Cash from operations positive three years running', ocfRun.length === 3 && ocfRun.every((r) => r.ocf) ? ocfRun.every((r) => r.ocf!.value > 0) : null, ocfRun.length === 3 && ocfRun.every((r) => r.ocf) ? ocfRun.map((r) => `${r.label} ${big(r.ocf!.value)}`).join(', ') + '.' : 'needs three years'),
    check('Interest covered 5× by operating profit', opInc !== null && intExp !== null ? intExp <= 0 || opInc / intExp >= 5 : null, opInc !== null && intExp !== null ? (intExp <= 0 ? 'No interest cost.' : `Operating profit is ${x(opInc / intExp)} the interest cost.`) : 'no interest figure'),
    check('Borrowings less than equity', haveBal && eq !== null ? eq > 0 && debt < eq : null, haveBal && eq !== null ? (eq > 0 ? `Debt is ${pc(debt / eq)} of equity.` : 'Equity is negative.') : 'no equity figure'),
  ];

  // ---------- Dividends
  const paid = yrs.slice(-5).map((r) => v(r.dividendsPaid) ?? 0);
  const pays = (v(last?.dividendsPaid) ?? 0) > 0 || (yieldPct ?? 0) > 0;
  const dps = yrs.slice(-4).map((r) => v(r.dividendsPerShare) ?? v(r.dividendsPaid));
  const payout = pays && v(last?.netIncome) ? (v(last?.dividendsPaid) ?? 0) / v(last?.netIncome)! : null;
  const fcfCover = pays && fcfLast ? (v(last?.dividendsPaid) ?? 0) / fcfLast : null;
  const dividends: Check[] = [
    check('Pays a dividend', pays, pays ? `Yield ${yieldPct !== null ? `${yieldPct.toFixed(2)}%` : 'unknown'}.` : 'No dividend.'),
    check('Yield of 2% or more', yieldPct !== null ? yieldPct >= 2 : pays ? null : false, yieldPct !== null ? `${yieldPct.toFixed(2)}%.` : pays ? 'no yield figure' : 'No dividend.'),
    check('Paid every year for five years', paid.length >= 5 ? paid.every((p) => p > 0) : pays ? null : false, paid.length >= 5 ? `${paid.filter((p) => p > 0).length} of the last 5 years.` : pays ? 'fewer than five years of figures' : 'No dividend.'),
    check('Dividend growing', pays && dps.every((d) => d !== null && d > 0) && dps.length >= 3 ? dps.at(-1)! > dps[0]! : pays ? null : false, pays && dps.every((d) => d !== null && d > 0) && dps.length >= 3 ? `Up ${pc(dps.at(-1)! / dps[0]! - 1)} over ${dps.length - 1} years.` : pays ? 'not enough history' : 'No dividend.'),
    check('Covered by profit (payout under 75%)', payout !== null ? payout > 0 && payout < 0.75 : pays ? null : false, payout !== null ? `Dividends were ${pc(payout)} of net profit.` : pays ? 'no profit figure' : 'No dividend.'),
    check('Covered by free cash flow', fcfCover !== null ? fcfLast! > 0 && fcfCover < 0.75 : pays ? null : false, fcfCover !== null ? (fcfLast! > 0 ? `Dividends were ${pc(fcfCover)} of free cash flow.` : 'Free cash flow was negative.') : pays ? 'no free cash flow' : 'No dividend.'),
  ];

  const axis = (key: Axis['key'], label: string, checks: Check[]): Axis => ({ key, label, checks, score: checks.filter((c) => c.pass).length });
  return {
    axes: [axis('value', 'Value', value), axis('future', 'Future growth', future), axis('past', 'Past performance', past), axis('health', 'Financial health', health), axis('dividends', 'Dividends', dividends)],
    fair,
    fairNote: note,
  };
}
