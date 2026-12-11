import 'server-only';

// Builds the statements chart from SEC company facts (as reported, in the company's own
// reporting currency) or from an uploaded annual report.

import type { ArExtraction } from '@/lib/annual-report';
import { finishPeriod, fiscalYearLabel, quarterLabel, type ChartPeriod, type StatementChartData } from '@/lib/statement-chart';
import { annualSeries, collect, instants, quarterly, TAGS, type CompanyFacts, type Entry } from './xbrl';
import { reportingCurrencyOf } from './foreign';

const DAY = 86_400_000;
const LIABILITIES = ['Liabilities'];
const TOTAL_EQUITY = ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'Equity', 'StockholdersEquity', 'EquityAttributableToOwnersOfParent'];

/** Value of a balance sheet line at a date, allowing a few days' difference in how the date is tagged. */
function at(series: Entry[], end: string): number | null {
  let best: Entry | null = null;
  for (const e of series) {
    const gap = Math.abs(Date.parse(e.end) - Date.parse(end));
    if (gap <= 7 * DAY && (!best || gap < Math.abs(Date.parse(best.end) - Date.parse(end)))) best = e;
  }
  return best ? best.val : null;
}

export function chartFromFacts(facts: CompanyFacts): StatementChartData {
  const currency = reportingCurrencyOf(facts) ?? 'USD';
  const flows = {
    revenue: collect(facts, TAGS.revenue, currency),
    netIncome: collect(facts, TAGS.netIncome, currency),
    ocf: collect(facts, TAGS.ocf, currency),
    capex: collect(facts, TAGS.capex, currency),
    nii: collect(facts, ['InterestIncomeExpenseNet'], currency),
    nonInterest: collect(facts, ['NoninterestIncome'], currency),
  };
  // Banks often report revenue only for the year: elsewhere it is net interest income
  // plus non-interest income, which is how they define it.
  let bankRevenue = false;
  const revenueOf = (rev: number | undefined, nii: number | undefined, non: number | undefined) => {
    if (rev !== undefined) return rev;
    if (nii !== undefined && non !== undefined) {
      bankRevenue = true;
      return nii + non;
    }
    return null;
  };
  const bs = {
    totalAssets: instants(collect(facts, TAGS.totalAssets, currency)),
    liabilities: instants(collect(facts, LIABILITIES, currency)),
    totalEquity: instants(collect(facts, TOTAL_EQUITY, currency)),
  };
  let derivedLiabilities = false;
  const balanceAt = (end: string) => {
    const totalAssets = at(bs.totalAssets, end);
    const totalEquity = at(bs.totalEquity, end);
    let totalLiabilities = at(bs.liabilities, end);
    if (totalLiabilities === null && totalAssets !== null && totalEquity !== null) {
      totalLiabilities = totalAssets - totalEquity;
      derivedLiabilities = true;
    }
    return { totalAssets, totalLiabilities, totalEquity };
  };

  // Annual: every fiscal year any of the three main lines is reported for.
  const annualBy = Object.fromEntries(Object.entries(flows).map(([k, e]) => [k, new Map(annualSeries(e).map((x) => [x.end, x.val]))])) as Record<keyof typeof flows, Map<string, number>>;
  const annualEnds = [...new Set([...annualBy.revenue.keys(), ...annualBy.netIncome.keys(), ...annualBy.ocf.keys()])].sort();
  const annual: ChartPeriod[] = annualEnds.map((end) => ({
    end,
    label: fiscalYearLabel(end),
    v: finishPeriod({
      revenue: revenueOf(annualBy.revenue.get(end), annualBy.nii.get(end), annualBy.nonInterest.get(end)),
      netIncome: annualBy.netIncome.get(end) ?? null,
      ocf: annualBy.ocf.get(end) ?? null,
      capex: annualBy.capex.get(end) ?? null,
      ...balanceAt(end),
    }),
  }));

  // Quarterly: reported quarters, and quarters worked out from year-to-date figures
  // (the fourth quarter is the full year less the first nine months).
  const qBy = Object.fromEntries(Object.entries(flows).map(([k, e]) => [k, quarterly(e, (a) => a)])) as unknown as Record<keyof typeof flows, Map<string, { value: number }>>;
  const qEnds = [...new Set([...qBy.revenue.keys(), ...qBy.netIncome.keys(), ...qBy.ocf.keys()])].sort();
  // Two labels the same month (a 52/53-week year) would read as one bar; keep the later.
  const quarterlyRaw: ChartPeriod[] = qEnds.map((end) => ({
    end,
    label: quarterLabel(end),
    v: finishPeriod({
      revenue: revenueOf(qBy.revenue.get(end)?.value, qBy.nii.get(end)?.value, qBy.nonInterest.get(end)?.value),
      netIncome: qBy.netIncome.get(end)?.value ?? null,
      ocf: qBy.ocf.get(end)?.value ?? null,
      capex: qBy.capex.get(end)?.value ?? null,
      ...balanceAt(end),
    }),
  }));
  const quarterlyRows = quarterlyRaw.filter((p, i) => quarterlyRaw[i + 1]?.label !== p.label);
  // Foreign filers' occasional quarterly figures (in 6-K reports) leave gaps; their view is annual only.
  const lastAnnualForm = [...annualSeries(flows.revenue), ...annualSeries(flows.netIncome)].sort((a, b) => a.end.localeCompare(b.end)).at(-1)?.form ?? '';
  const foreignFiler = /^(20-F|40-F)/.test(lastAnnualForm);

  const notes: string[] = [];
  if (currency !== 'USD') notes.push(`Figures in ${currency}, the currency the company reports in.`);
  if (bankRevenue) notes.push('Where revenue is not reported as one line, it is net interest income plus non-interest income.');
  if (derivedLiabilities) notes.push('Where total liabilities are not reported as one line, they are total assets less total equity.');
  const enough = !foreignFiler && quarterlyRows.length >= 2;
  return {
    currency,
    annual,
    quarterly: enough ? quarterlyRows : [],
    quarterlyNote: enough ? null : 'This company reports to the SEC once a year, so there are no quarterly figures.',
    notes,
    source: 'SEC filings',
  };
}

export function chartFromAnnualReport(ex: ArExtraction): StatementChartData {
  const get = (field: string, end: string) => ex.figures.find((f) => f.field === field && f.periodEnd === end && f.status !== 'unverified')?.value ?? null;
  const ends = [...new Set(ex.years.map((y) => y.periodEnd))].sort();
  let derived = false;
  const annual: ChartPeriod[] = ends.map((end) => {
    const totalAssets = get('totalAssets', end);
    const totalEquity = get('equity', end);
    const totalLiabilities = totalAssets !== null && totalEquity !== null ? totalAssets - totalEquity : null;
    if (totalLiabilities !== null) derived = true;
    return {
      end,
      label: fiscalYearLabel(end),
      v: finishPeriod({ revenue: get('revenue', end), netIncome: get('netIncome', end), ocf: get('ocf', end), capex: get('capex', end), totalAssets, totalLiabilities, totalEquity }),
    };
  });
  return {
    currency: ex.currency,
    annual,
    quarterly: [],
    quarterlyNote: 'Figures come from the uploaded annual report, so only full years are shown.',
    notes: [
      ...(ex.currency !== 'USD' ? [`Figures in ${ex.currency}, the currency the company reports in.`] : []),
      ...(derived ? ["Total liabilities are total assets less shareholders' equity, so they include any minority interests."] : []),
    ],
    source: ex.files.length > 1 ? 'the uploaded annual reports' : 'the uploaded annual report',
  };
}
