// The statements chart on a company page: a few headline lines from each statement,
// by year and by quarter, so the shape of a business can be read at a glance.

export type StatementTab = 'income' | 'balance' | 'cash';

export interface ChartPeriod {
  end: string; // period end, YYYY-MM-DD
  label: string; // "2025" or "Sep 2025"
  v: Record<string, number | null>;
}

export interface StatementChartData {
  currency: string;
  annual: ChartPeriod[]; // oldest first
  quarterly: ChartPeriod[]; // oldest first; empty when the company does not report quarters
  quarterlyNote: string | null; // why there is no quarterly view
  notes: string[];
  source: string;
}

export const STATEMENT_SERIES: Record<StatementTab, { key: string; label: string }[]> = {
  income: [
    { key: 'revenue', label: 'Revenue' },
    { key: 'netIncome', label: 'Net income' },
  ],
  balance: [
    { key: 'totalAssets', label: 'Total assets' },
    { key: 'totalLiabilities', label: 'Total liabilities' },
    { key: 'totalEquity', label: 'Total equity' },
  ],
  cash: [
    { key: 'ocf', label: 'Operating cash flow' },
    { key: 'capex', label: 'Capital expenditure' },
    { key: 'fcf', label: 'Free cash flow' },
  ],
};

export const STATEMENT_TABS: { key: StatementTab; label: string }[] = [
  { key: 'income', label: 'Income statement' },
  { key: 'balance', label: 'Balance sheet' },
  { key: 'cash', label: 'Cash flow' },
];

/** Year a fiscal year belongs to: years ending in the first days of January count as the prior year. */
export function fiscalYearLabel(end: string): string {
  const d = new Date(`${end}T00:00:00Z`);
  return String(d.getUTCMonth() === 0 && d.getUTCDate() <= 10 ? d.getUTCFullYear() - 1 : d.getUTCFullYear());
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function quarterLabel(end: string): string {
  return `${MONTHS[Number(end.slice(5, 7)) - 1]} ${end.slice(0, 4)}`;
}

/** Free cash flow and the capex sign, filled in once the raw lines are known. Capex is shown as an outflow. */
export function finishPeriod(v: Record<string, number | null>): Record<string, number | null> {
  const capex = v.capex === null || v.capex === undefined ? null : -Math.abs(v.capex);
  const ocf = v.ocf ?? null;
  return { ...v, capex, fcf: ocf !== null && capex !== null ? ocf + capex : null };
}
