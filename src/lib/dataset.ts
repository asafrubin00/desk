// The company dataset: everything read from filings and the price provider, in one
// serialisable object. It is built server-side, stored verbatim with every saved
// assessment version, and is the only input the client-side calculations read - so a
// saved version can always be recomputed exactly as it was.

import type { ArExtraction, ArListing } from './annual-report';

export const DATASET_SCHEMA = 4;

/** Where a reported figure came from, precisely enough to open the filing. */
export interface SourceRef {
  tag: string;
  form: string;
  accn: string;
  filed: string;
  /** Period start for durations; absent for balance-sheet instants. */
  start?: string;
  end: string;
  fy?: number;
  fp?: string;
  url: string;
}

export interface Fig {
  value: number;
  src: SourceRef;
  /** Set when the value is derived from reported facts rather than read directly. */
  derivation?: string;
}

export type Route =
  | 'operating'
  | 'bank'
  | 'insurer'
  | 'reit'
  | 'fund'
  | 'spac'
  | 'foreign-filer'
  | 'non-usd'
  | 'no-data';

export interface RouteDecision {
  route: Route;
  supported: boolean;
  label: string;
  reason: string;
  /** What a future release would assess instead. */
  futureMethod?: string;
  /** Banks and insurers are assessed on book value and returns on equity instead of cash flow. */
  financial?: 'bank' | 'insurer';
}

export interface Identity {
  ticker: string;
  name: string;
  cik: number;
  exchange: string | null;
  sic: string | null;
  sicDescription: string | null;
  fiscalYearEnd: string | null;
  stateOfIncorporation: string | null;
  filerCategory: string | null;
  edgarUrl: string;
}

export interface FilingRef {
  form: string;
  filed: string;
  reportDate: string | null;
  accn: string;
  url: string;
}

export interface AnnualRow {
  label: string; // e.g. "FY2026"
  start: string;
  end: string;
  revenue: Fig | null;
  grossProfit: Fig | null;
  operatingIncome: Fig | null;
  pretaxIncome: Fig | null;
  incomeTax: Fig | null;
  netIncome: Fig | null;
  epsDiluted: Fig | null;
  dilutedShares: Fig | null;
  ocf: Fig | null;
  capex: Fig | null;
  sbc: Fig | null;
  dAndA: Fig | null;
  deferredTax: Fig | null;
  acquisitions: Fig | null;
  dividendsPaid: Fig | null;
  buybacks: Fig | null;
  debtIssued: Fig | null;
  debtRepaid: Fig | null;
  financeLeasePrincipal: Fig | null;
  /** Right-of-use assets acquired under new finance leases - investment that bypasses capex. */
  financeLeaseAssetsObtained: Fig | null;
  interestExpense: Fig | null;
  interestIncome: Fig | null;
  dividendsPerShare: Fig | null;
}

export interface QuarterRow {
  label: string; // e.g. "Q4 FY2026"
  start: string;
  end: string;
  revenue: Fig | null;
  netIncome: Fig | null;
  ocf: Fig | null;
  capex: Fig | null;
}

export type TtmMethod = 'annual-plus-ytd' | 'latest-fiscal-year' | 'fallback-fiscal-year' | 'unavailable';

export interface TtmFigure {
  value: number | null;
  through: string | null;
  method: TtmMethod;
  /** Plain statement of how the number was produced, shown beside it. */
  explanation: string;
  parts?: { annual: Fig; ytd?: Fig; priorYtd?: Fig };
}

export interface BalanceSheet {
  asOf: string | null;
  cash: Fig | null;
  shortTermInvestments: Fig | null;
  longTermInvestments: Fig | null;
  shortTermDebt: Fig | null;
  longTermDebt: Fig | null;
  operatingLeaseLiabilities: Fig | null;
  financeLeaseLiabilities: Fig | null;
  equity: Fig | null;
  goodwill: Fig | null;
  totalAssets: Fig | null;
  /** Items requested but reported only at another date - excluded, with the date. */
  misaligned: { item: string; end: string }[];
}

export interface ShareCount {
  /** Diluted weighted-average shares of the most recent reported period. */
  latestDiluted: Fig | null;
  /** Shares outstanding from the latest cover page. */
  coverPage: Fig | null;
  /** Split ratio applied to reported per-share figures since they were filed. */
  splitAdjustment: { factor: number; note: string } | null;
}

export interface UnusualItem {
  id: string;
  label: string;
  tag: string;
  /** Sign convention: positive = a charge that reduced earnings. */
  chargeSign: 1 | -1;
  byYear: { label: string; fig: Fig | null }[];
  recurrence: { present: number; of: number };
  note: string;
}

export interface DataFlag {
  severity: 'info' | 'caution' | 'material';
  code: string;
  message: string;
  sourceUrl?: string;
}

export interface PriceQuote {
  price: number | null;
  currency: string | null;
  /** ISO timestamp of the last trade the provider reports. */
  asOf: string | null;
  provider: string;
  providerNote: string;
  exchange: string | null;
  stale: boolean;
  staleReason: string | null;
  fetchedAt: string;
  error: string | null;
  splits: { date: string; ratio: number }[];
}

export interface Dataset {
  schema: number;
  builtAt: string;
  identity: Identity;
  route: RouteDecision;
  reportingCurrency: string | null;
  latestAnnualFiling: FilingRef | null;
  latestFiling: FilingRef | null;
  annual: AnnualRow[];
  quarters: QuarterRow[];
  ttm: {
    ocf: TtmFigure;
    capex: TtmFigure;
    revenue: TtmFigure;
    netIncome: TtmFigure;
    sbc: TtmFigure;
    financeLeasePrincipal: TtmFigure;
    financeLeaseAssetsObtained: TtmFigure;
    dAndA: TtmFigure;
  };
  balance: BalanceSheet;
  shares: ShareCount;
  unusual: UnusualItem[];
  flags: DataFlag[];
  price: PriceQuote;
  sources: { label: string; url: string }[];
  /** Bank and insurer figures; absent for other companies and for datasets saved before Oct 2026. */
  fin?: FinancialData | null;
  /** Set when the figures were read from an uploaded annual report rather than SEC filings. */
  origin?: { kind: 'annual-report'; extraction: ArExtraction; listing: ArListing } | null;
}

/** One fiscal year of the figures that describe a bank or an insurer. Balance items are at the year end. */
export interface FinYear {
  label: string;
  end: string;
  netIncome: Fig | null;
  /** Net income after preferred dividends - what belongs to ordinary shareholders. */
  netIncomeCommon: Fig | null;
  equity: Fig | null;
  preferred: Fig | null;
  goodwill: Fig | null;
  intangibles: Fig | null;
  totalAssets: Fig | null;
  // Banks
  netInterestIncome: Fig | null;
  provisions: Fig | null;
  nonInterestIncome: Fig | null;
  nonInterestExpense: Fig | null;
  loans: Fig | null;
  deposits: Fig | null;
  // Insurers
  premiumsEarned: Fig | null;
  claims: Fig | null;
  netInvestmentIncome: Fig | null;
  investmentGains: Fig | null;
}

export interface FinancialData {
  kind: 'bank' | 'insurer';
  years: FinYear[];
  /** Latest balance-sheet items (may be from a quarterly report), for price-to-book. */
  latest: { asOf: string | null; equity: Fig | null; preferred: Fig | null; goodwill: Fig | null; intangibles: Fig | null };
}
