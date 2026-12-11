// Figures read from an uploaded annual report: the shape shared by server and client.
// Plain data only.

export type ArFieldKind = 'flow' | 'instant' | 'perShare' | 'shares';

export interface ArField {
  key: string;
  label: string;
  kind: ArFieldKind;
  /** Stored as a positive amount whatever the printed sign (payments, liabilities, charges). */
  positive?: boolean;
  /** Needed for a usable assessment. */
  essential?: boolean;
  hint: string;
}

export const AR_FIELDS: ArField[] = [
  { key: 'revenue', label: 'Revenue', kind: 'flow', essential: true, hint: 'Group revenue or turnover (not including joint ventures unless that is the headline line).' },
  { key: 'operatingIncome', label: 'Operating profit', kind: 'flow', hint: 'Statutory operating profit from the income statement.' },
  { key: 'pretaxIncome', label: 'Profit before tax', kind: 'flow', hint: 'Statutory profit before tax.' },
  { key: 'incomeTax', label: 'Tax expense', kind: 'flow', hint: 'Income tax expense, as a positive number when it is a charge.' },
  { key: 'netIncome', label: 'Profit attributable to shareholders', kind: 'flow', essential: true, hint: 'Profit for the year attributable to equity holders of the parent (not including non-controlling interests).' },
  { key: 'epsDiluted', label: 'Diluted EPS', kind: 'perShare', essential: true, hint: 'Statutory diluted earnings per share (basic only if diluted is not given). Often in pence or cents.' },
  { key: 'dilutedShares', label: 'Diluted weighted average shares', kind: 'shares', essential: true, hint: 'Weighted average number of shares used for diluted EPS (often in millions, in the EPS note).' },
  { key: 'sharesOutstanding', label: 'Shares in issue at year end', kind: 'shares', hint: 'Ordinary shares in issue at the balance-sheet date, excluding treasury shares if stated.' },
  { key: 'ocf', label: 'Cash from operating activities', kind: 'flow', essential: true, hint: 'Net cash from operating activities in the cash flow statement.' },
  { key: 'capex', label: 'Capital expenditure', kind: 'flow', positive: true, essential: true, hint: 'Purchases of property, plant and equipment (add purchases of intangible assets only if the company reports them as one line).' },
  { key: 'sbc', label: 'Share-based payments', kind: 'flow', hint: 'Share-based payment charge added back in the cash flow reconciliation.' },
  { key: 'dAndA', label: 'Depreciation and amortisation', kind: 'flow', hint: 'Depreciation and amortisation, from the cash flow reconciliation or notes.' },
  { key: 'dividendsPaid', label: 'Dividends paid', kind: 'flow', positive: true, hint: 'Equity dividends paid to shareholders of the parent.' },
  { key: 'buybacks', label: 'Share buybacks', kind: 'flow', positive: true, hint: 'Purchase of own shares.' },
  { key: 'leasePrincipal', label: 'Lease repayments', kind: 'flow', positive: true, hint: 'Principal element of lease payments (financing activities).' },
  { key: 'interestExpense', label: 'Finance costs', kind: 'flow', positive: true, hint: 'Finance costs / interest expense in the income statement.' },
  { key: 'dividendsPerShare', label: 'Dividend per share', kind: 'perShare', hint: 'Total dividend per share declared for the year.' },
  { key: 'cash', label: 'Cash and cash equivalents', kind: 'instant', essential: true, hint: 'Cash and cash equivalents on the balance sheet.' },
  { key: 'shortTermDebt', label: 'Borrowings due within a year', kind: 'instant', positive: true, hint: 'Current borrowings / loans and overdrafts (excluding lease liabilities if shown separately).' },
  { key: 'longTermDebt', label: 'Borrowings due after a year', kind: 'instant', positive: true, hint: 'Non-current borrowings (excluding lease liabilities if shown separately).' },
  { key: 'leaseLiabilities', label: 'Lease liabilities', kind: 'instant', positive: true, hint: 'Total lease liabilities, current plus non-current if both are shown (give the total line if printed).' },
  { key: 'equity', label: 'Equity attributable to shareholders', kind: 'instant', essential: true, hint: 'Equity attributable to equity holders of the parent.' },
  { key: 'goodwill', label: 'Goodwill', kind: 'instant', hint: 'Goodwill on the balance sheet.' },
  { key: 'intangibles', label: 'Other intangible assets', kind: 'instant', hint: 'Intangible assets other than goodwill.' },
  { key: 'totalAssets', label: 'Total assets', kind: 'instant', hint: 'Total assets.' },
];

export type ArFieldKey = (typeof AR_FIELDS)[number]['key'];

export interface ArFigure {
  field: string;
  /** Year end the figure belongs to, YYYY-MM-DD. */
  periodEnd: string;
  /** As printed in the report, e.g. "(1,234)". */
  printed: string;
  /** Converts the printed number to full units: 1e6 for "£m", 0.01 for pence. */
  multiplier: number;
  page: number;
  /** File the page is in, when more than one report was uploaded. */
  file?: string;
  quote: string;
  /** Full units of the reporting currency (or shares), sign normalised. */
  value: number | null;
  status: 'verified' | 'unverified' | 'manual';
  why?: string;
}

export interface ArYear {
  periodStart: string;
  periodEnd: string;
}

/** Everything read from the uploaded report(s); stored with the assessment as its source record. */
export interface ArExtraction {
  id: string;
  company: string;
  currency: string;
  years: ArYear[];
  figures: ArFigure[];
  files: { name: string; pages: number; readPages: number[] }[];
  checks: string[];
  model: string;
  readAt: string;
  readBy: string;
  sourceUrl: string | null;
}

/** The listing whose price is used. */
export interface ArListing {
  /** CNBC symbol, e.g. BA.-GB. */
  symbol: string;
  name: string;
  exchange: string;
}

export const arFieldOf = (key: string) => AR_FIELDS.find((f) => f.key === key);
