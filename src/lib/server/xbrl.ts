// Reading SEC XBRL "companyfacts" into dated, sourced figures.
//
// Pure functions over the parsed JSON so they can be tested against saved filings.
// Ported from an earlier project (api/dcf.js), keeping its hard-won rules (merge every tag in a
// chain because filers switch tags mid-history; restatements resolve to the latest
// filing) and fixing its trailing-twelve-month derivation, which did not check that a
// year-to-date figure actually started at the fiscal year start.

import type { AnnualRow, BalanceSheet, Fig, QuarterRow, SourceRef, TtmFigure, UnusualItem } from '../dataset';

export interface RawFact {
  start?: string;
  end: string;
  val: number;
  accn: string;
  fy?: number;
  fp?: string;
  form: string;
  filed: string;
  frame?: string;
}

export interface CompanyFacts {
  cik: number;
  entityName: string;
  facts: Record<string, Record<string, { label?: string; units: Record<string, RawFact[]> }>>;
}

export interface Entry extends RawFact {
  tag: string;
  prio: number;
  unit: string;
}

export type UrlFor = (accn: string) => string;

const DAY = 86_400_000;
const NAMESPACES = ['us-gaap', 'ifrs-full', 'dei'];
// 'Annual report' marks figures read from an uploaded report (see annual-report/dataset.ts).
export const ANNUAL_FORMS = /^(10-K|10-KT|20-F|40-F|Annual report)(\/A)?$/;
const PERIODIC_FORMS = /^(10-K|10-KT|10-Q|20-F|40-F|6-K|Annual report)(\/A)?$/;

// Tag chains: alternatives for the same line item in priority order, never summed.
export const TAGS = {
  revenue: [
    'RevenueFromContractWithCustomerExcludingAssessedTax',
    'Revenues',
    'RevenueFromContractWithCustomerIncludingAssessedTax',
    'SalesRevenueNet',
    'SalesRevenueGoodsNet',
    'Revenue',
    'RevenueFromContractsWithCustomers',
  ],
  grossProfit: ['GrossProfit'],
  operatingIncome: ['OperatingIncomeLoss', 'ProfitLossFromOperatingActivities'],
  pretaxIncome: [
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
    'IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic',
    'ProfitLossBeforeTax',
  ],
  incomeTax: ['IncomeTaxExpenseBenefit', 'IncomeTaxExpenseContinuingOperations'],
  netIncome: ['NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLossAttributableToOwnersOfParent', 'ProfitLoss'],
  epsDiluted: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'DilutedEarningsLossPerShare', 'DilutedEarningsLossPerShareFromContinuingOperations'],
  dilutedShares: ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'AdjustedWeightedAverageShares', 'WeightedAverageShares'],
  ocf: [
    'NetCashProvidedByUsedInOperatingActivities',
    'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
    'CashFlowsFromUsedInOperatingActivities',
  ],
  capex: [
    'PaymentsToAcquirePropertyPlantAndEquipment',
    'PaymentsToAcquireProductiveAssets',
    // Verizon and other telecoms: the whole capital programme despite the "Other".
    'PaymentsToAcquireOtherProductiveAssets',
    'PaymentsToAcquireOtherPropertyPlantAndEquipment',
    'PaymentsForCapitalImprovements',
    'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
    // IFRS filers that report one capital-spending line (Shell): may include intangibles.
    'PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets',
    'PurchaseOfOtherLongtermAssetsClassifiedAsInvestingActivities',
  ],
  sbc: ['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense', 'AdjustmentsForSharebasedPayments', 'ExpenseFromSharebasedPaymentTransactionsWithEmployees'],
  dAndA: [
    'DepreciationDepletionAndAmortization',
    'DepreciationAmortizationAndAccretionNet',
    'DepreciationAndAmortization',
    'DepreciationAmortizationAndOther',
    'DepreciationAndAmortisationExpense',
    'AdjustmentsForDepreciationAndAmortisationExpense',
    // IFRS: includes impairments. Broader, so after the plain D&A tags.
    'DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss',
    'AdjustmentsForDepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss',
    // Narrower: depreciation of property only. Used last, and labelled when it is.
    'Depreciation',
  ],
  deferredTax: ['DeferredIncomeTaxExpenseBenefit', 'DeferredIncomeTaxesAndTaxCredits', 'DeferredTaxExpenseIncome'],
  acquisitions: [
    'PaymentsToAcquireBusinessesNetOfCashAcquired',
    'PaymentsToAcquireBusinessesGross',
    'PaymentsToAcquireBusinessesAndInterestInAffiliates',
    'CashFlowsUsedInObtainingControlOfSubsidiariesOrOtherBusinessesClassifiedAsInvestingActivities',
  ],
  dividendsPaid: ['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends', 'PaymentsOfOrdinaryDividends', 'DividendsPaidToEquityHoldersOfParentClassifiedAsFinancingActivities', 'DividendsPaidClassifiedAsFinancingActivities'],
  buybacks: ['PaymentsForRepurchaseOfCommonStock', 'PaymentsForRepurchaseOfEquity', 'PaymentsToAcquireOrRedeemEntitysShares', 'PurchaseOfTreasuryShares'],
  debtIssued: [
    'ProceedsFromIssuanceOfLongTermDebt',
    'ProceedsFromDebtMaturingInMoreThanThreeMonths',
    'ProceedsFromIssuanceOfDebt',
    'ProceedsFromIssuanceOfSeniorLongTermDebt',
    'ProceedsFromBorrowingsClassifiedAsFinancingActivities',
    'ProceedsFromNoncurrentBorrowings',
    'ProceedsFromIssueOfBondsNotesAndDebentures',
  ],
  debtRepaid: [
    'RepaymentsOfLongTermDebt',
    'RepaymentsOfDebtMaturingInMoreThanThreeMonths',
    'RepaymentsOfDebt',
    'RepaymentsOfSeniorDebt',
    'RepaymentsOfBorrowingsClassifiedAsFinancingActivities',
    'RepaymentsOfNoncurrentBorrowings',
    'RepaymentsOfBondsNotesAndDebentures',
  ],
  // IFRS 16 treats every lease like a finance lease: principal repayments sit in financing.
  financeLeasePrincipal: ['FinanceLeasePrincipalPayments', 'PaymentsOfLeaseLiabilitiesClassifiedAsFinancingActivities'],
  financeLeaseAssetsObtained: ['RightOfUseAssetObtainedInExchangeForFinanceLeaseLiability'],
  interestExpense: ['InterestExpenseNonoperating', 'InterestExpense', 'InterestExpenseDebt', 'FinanceCosts'],
  interestIncome: ['InvestmentIncomeInterest', 'InvestmentIncomeInterestAndDividend', 'InvestmentIncomeNet', 'FinanceIncome'],
  dividendsPerShare: ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid', 'DividendsRecognisedAsDistributionsToOwnersPerShare', 'DividendsPaidOrdinarySharesPerShare'],
  // Balance sheet (instants)
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'CashAndCashEquivalents'],
  shortTermInvestments: ['ShortTermInvestments', 'MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent'],
  longTermInvestments: ['LongTermInvestments', 'MarketableSecuritiesNoncurrent'],
  shortTermDebt: ['LongTermDebtCurrent', 'DebtCurrent', 'ShortTermBorrowings', 'CommercialPaper', 'CurrentBorrowings', 'ShorttermBorrowings'],
  longTermDebt: ['LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermDebt', 'NoncurrentBorrowings', 'LongtermBorrowings'],
  operatingLeaseLiabilities: ['OperatingLeaseLiability'],
  financeLeaseLiabilities: ['FinanceLeaseLiability', 'LeaseLiabilities'],
  equity: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', 'EquityAttributableToOwnersOfParent', 'Equity'],
  goodwill: ['Goodwill'],
  totalAssets: ['Assets'],
  coverShares: ['EntityCommonStockSharesOutstanding'],
  // Banks and insurers
  netIncomeCommon: ['NetIncomeLossAvailableToCommonStockholdersBasic', 'NetIncomeLossAvailableToCommonStockholdersDiluted'],
  preferred: ['PreferredStockValue', 'PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount', 'PreferredStockValueOutstanding', 'PreferredStockIncludingAdditionalPaidInCapital'],
  intangibles: ['IntangibleAssetsNetExcludingGoodwill', 'FiniteLivedIntangibleAssetsNet', 'IntangibleAssetsOtherThanGoodwill'],
  indefiniteIntangibles: ['IndefiniteLivedIntangibleAssetsExcludingGoodwill'],
  netInterestIncome: ['InterestIncomeExpenseNet', 'InterestIncomeExpenseAfterProvisionForLoanLoss'],
  provisions: ['ProvisionForLoanLeaseAndOtherLosses', 'ProvisionForLoanAndLeaseLosses', 'ProvisionForCreditLosses', 'FinancingReceivableExcludingAccruedInterestCreditLossExpenseReversal', 'ProvisionForLoanLossesExpensed'],
  nonInterestIncome: ['NoninterestIncome'],
  nonInterestExpense: ['NoninterestExpense'],
  loans: ['LoansAndLeasesReceivableNetReportedAmount', 'FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss', 'LoansAndLeasesReceivableNetOfDeferredIncome', 'NotesReceivableNet'],
  deposits: ['Deposits'],
  premiumsEarned: ['PremiumsEarnedNet', 'PremiumsEarnedNetPropertyAndCasualty'],
  claims: ['PolicyholderBenefitsAndClaimsIncurredNet', 'LiabilityForUnpaidClaimsAndClaimsAdjustmentExpenseIncurredClaims1', 'BenefitsLossesAndExpenses'],
  netInvestmentIncome: ['NetInvestmentIncome', 'InvestmentIncomeNet'],
  investmentGains: ['GainLossOnInvestments', 'EquitySecuritiesFvNiGainLoss', 'MarketableSecuritiesGainLossExcludingOtherThanTemporaryImpairments'],
} as const;

/** Tags whose value only approximates the line item; the UI labels them. */
export const NARROW_TAGS: Record<string, string> = {
  Depreciation: 'Depreciation only - amortisation is not included in this tag.',
  InvestmentIncomeNet: 'Net investment income - includes dividends and gains, not just interest.',
  PaymentsForCapitalImprovements: 'Capital improvements only - may understate total capital spending.',
};

export function collect(facts: CompanyFacts, chain: readonly string[], unit: string): Entry[] {
  const out: Entry[] = [];
  chain.forEach((tag, prio) => {
    for (const ns of NAMESPACES) {
      const found = facts.facts[ns]?.[tag]?.units?.[unit];
      if (found?.length) for (const e of found) out.push({ ...e, tag, prio, unit });
    }
  });
  return out;
}

/** Units present for a tag chain - used to detect non-USD reporting. */
export function unitsFor(facts: CompanyFacts, chain: readonly string[]): string[] {
  const units = new Set<string>();
  for (const tag of chain) for (const ns of NAMESPACES) for (const u of Object.keys(facts.facts[ns]?.[tag]?.units ?? {})) units.add(u);
  return [...units];
}

const days = (e: { start?: string; end: string }) => (e.start ? (Date.parse(e.end) - Date.parse(e.start)) / DAY : 0);

// Higher-priority tag first, then the latest filing (restatements win).
function better(a: Entry | undefined, b: Entry): Entry {
  if (!a) return b;
  if (a.prio !== b.prio) return a.prio < b.prio ? a : b;
  return a.filed >= b.filed ? (a.filed === b.filed && a.accn < b.accn ? b : a) : b;
}

function dedupe(entries: Entry[], key: (e: Entry) => string): Entry[] {
  const m = new Map<string, Entry>();
  for (const e of entries) m.set(key(e), better(m.get(key(e)), e));
  return [...m.values()];
}

export function toFig(e: Entry, urlFor: UrlFor, derivation?: string): Fig {
  const src: SourceRef = {
    tag: e.tag,
    form: e.form,
    accn: e.accn,
    filed: e.filed,
    start: e.start,
    end: e.end,
    fy: e.fy,
    fp: e.fp,
    url: urlFor(e.accn),
  };
  return derivation ? { value: e.val, src, derivation } : { value: e.val, src };
}

/** Durations only from periodic reports, deduplicated by exact period. */
export function durations(entries: Entry[]): Entry[] {
  return dedupe(
    entries.filter((e) => e.start && PERIODIC_FORMS.test(e.form)),
    (e) => `${e.start}:${e.end}`,
  );
}

export function annualSeries(entries: Entry[]): Entry[] {
  return dedupe(
    entries.filter((e) => e.start && ANNUAL_FORMS.test(e.form) && days(e) >= 330 && days(e) <= 400),
    (e) => `${e.start}:${e.end}`,
  ).sort((a, b) => a.end.localeCompare(b.end));
}

export function instants(entries: Entry[]): Entry[] {
  return dedupe(
    entries.filter((e) => !e.start && PERIODIC_FORMS.test(e.form)),
    (e) => e.end,
  ).sort((a, b) => a.end.localeCompare(b.end));
}

const near = (a: string, b: string, tolDays: number) => Math.abs(Date.parse(a) - Date.parse(b)) <= tolDays * DAY;
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

/**
 * Trailing twelve months for a flow item.
 *
 * Interim cash-flow statements are year-to-date. TTM = last fiscal year + current YTD −
 * prior-year YTD of the same length, where both YTD figures must start at their fiscal
 * year start. If the latest reported period *is* the fiscal year, TTM equals it and
 * says so. If interim filings exist but cannot be reconciled, the fiscal year is used
 * and the fallback is stated.
 */
export function ttm(entries: Entry[], urlFor: UrlFor, latestPeriodicEnd: string | null, latestFyEnd: string | null = null): TtmFigure {
  const annual = annualSeries(entries);
  const last = annual.at(-1);
  if (!last) return { value: null, through: null, method: 'unavailable', explanation: 'No annual figure is reported.' };
  // An item last reported for an earlier fiscal year than the company's latest is not
  // a trailing figure at all; substituting it would present old data as current.
  if (latestFyEnd && last.end < latestFyEnd) {
    return {
      value: null,
      through: null,
      method: 'unavailable',
      explanation: `Last reported for the fiscal year ended ${last.end}; not reported in the latest annual report (to ${latestFyEnd}).`,
    };
  }
  const all = durations(entries);
  const fyStart = addDays(last.end, 1);
  const ytds = all
    .filter((e) => e.end > last.end && near(e.start!, fyStart, 7) && days(e) < 330)
    .sort((a, b) => b.end.localeCompare(a.end) || days(b) - days(a));
  const lastFig = toFig(last, urlFor);
  const fyLabel = `fiscal year ended ${last.end}`;

  if (!ytds.length) {
    // Is there a later interim period at all? If the company has filed a 10-Q after
    // the annual report, failing to find its YTD figure is a fallback, not the norm.
    if (latestPeriodicEnd && latestPeriodicEnd > last.end) {
      return {
        value: last.val,
        through: last.end,
        method: 'fallback-fiscal-year',
        explanation: `Fallback: a later interim report (period to ${latestPeriodicEnd}) exists, but no year-to-date figure for this item could be read from it. The ${fyLabel} is used instead.`,
        parts: { annual: lastFig },
      };
    }
    return {
      value: last.val,
      through: last.end,
      method: 'latest-fiscal-year',
      explanation: `The latest reported period is the ${fyLabel}; no interim report has been filed since, so the trailing twelve months are that fiscal year.`,
      parts: { annual: lastFig },
    };
  }

  const ytd = ytds[0];
  const span = days(ytd);
  const priorStart = last.start!;
  const prior = all.find(
    (e) => near(e.start!, priorStart, 7) && Math.abs(days(e) - span) <= 10 && e.end < ytd.end && e.end <= last.end,
  );
  if (!prior) {
    return {
      value: last.val,
      through: last.end,
      method: 'fallback-fiscal-year',
      explanation: `Fallback: the ${Math.round(span / 30)}-month year-to-date figure to ${ytd.end} has no matching prior-year comparison in the filings, so trailing twelve months cannot be built. The ${fyLabel} is used instead.`,
      parts: { annual: lastFig },
    };
  }
  return {
    value: last.val + ytd.val - prior.val,
    through: ytd.end,
    method: 'annual-plus-ytd',
    explanation: `FY to ${last.end} + year-to-date to ${ytd.end} − same period a year earlier (to ${prior.end}).`,
    parts: { annual: lastFig, ytd: toFig(ytd, urlFor), priorYtd: toFig(prior, urlFor) },
  };
}

/**
 * Discrete quarters for a flow item, from direct quarterly facts where tagged and
 * otherwise from differences of year-to-date figures. Quarters of 12–16 weeks are
 * accepted to cover 52/53-week calendars (Costco's fourth quarter is 16 weeks).
 * Returns quarters keyed by end.
 */
export function quarterly(entries: Entry[], urlFor: UrlFor): Map<string, Fig> {
  const all = durations(entries);
  const annual = annualSeries(entries);
  const out = new Map<string, Fig>();

  for (const q of all.filter((e) => days(e) >= 80 && days(e) <= 115)) out.set(q.end, toFig(q, urlFor));

  // Fiscal year starts: each annual start, plus the year following the last annual.
  const starts = annual.map((a) => a.start!);
  if (annual.length) starts.push(addDays(annual.at(-1)!.end, 1));
  for (const s of starts) {
    const ytd = all
      .filter((e) => near(e.start!, s, 7) && days(e) >= 80 && days(e) <= 400)
      .sort((a, b) => days(a) - days(b));
    for (let i = 1; i < ytd.length; i++) {
      const cur = ytd[i];
      const prev = ytd[i - 1];
      const gap = days(cur) - days(prev);
      if (gap < 80 || gap > 115 || out.has(cur.end)) continue;
      const fig = toFig(cur, urlFor, `Derived: year-to-date to ${cur.end} (${cur.form} ${cur.filed}) less year-to-date to ${prev.end}.`);
      out.set(cur.end, { ...fig, value: cur.val - prev.val, src: { ...fig.src, start: addDays(prev.end, 1) } });
    }
  }
  return out;
}

export interface Financials {
  annual: AnnualRow[];
  quarters: QuarterRow[];
  ttm: Record<'ocf' | 'capex' | 'revenue' | 'netIncome' | 'sbc' | 'financeLeasePrincipal' | 'financeLeaseAssetsObtained' | 'dAndA', TtmFigure>;
  balance: BalanceSheet;
  latestDiluted: Fig | null;
  coverShares: Fig | null;
  unusual: UnusualItem[];
  annualForms: Set<string>;
  latestPeriodicEnd: string | null;
  narrowTagsUsed: { item: string; tag: string; note: string }[];
}

type FlowKey = Exclude<keyof AnnualRow, 'label' | 'start' | 'end'>;

const FLOW_UNITS: Partial<Record<FlowKey, string>> = {
  epsDiluted: 'USD/shares',
  dividendsPerShare: 'USD/shares',
  dilutedShares: 'shares',
};

const fyLabel = (end: string) => {
  // Fiscal years ending in the first weeks of January belong to the prior year
  // (retailers' 52/53-week years), which is how those companies name them.
  const d = new Date(end);
  const y = d.getUTCMonth() === 0 && d.getUTCDate() <= 10 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
  return `FY${y}`;
};

export function buildFinancials(facts: CompanyFacts, urlFor: UrlFor, maxYears = 8): Financials {
  const flowKeys: FlowKey[] = [
    'revenue', 'grossProfit', 'operatingIncome', 'pretaxIncome', 'incomeTax', 'netIncome', 'epsDiluted', 'dilutedShares',
    'ocf', 'capex', 'sbc', 'dAndA', 'deferredTax', 'acquisitions', 'dividendsPaid', 'buybacks', 'debtIssued', 'debtRepaid',
    'financeLeasePrincipal', 'financeLeaseAssetsObtained', 'interestExpense', 'interestIncome', 'dividendsPerShare',
  ];
  const entries: Record<string, Entry[]> = {};
  for (const k of flowKeys) entries[k] = collect(facts, TAGS[k as keyof typeof TAGS], FLOW_UNITS[k] ?? 'USD');

  // The anchor periods: fiscal years with operating cash flow, else revenue, else net income.
  const anchor = [entries.ocf, entries.revenue, entries.netIncome].map(annualSeries).find((s) => s.length) ?? [];
  const annualForms = new Set(anchor.map((e) => e.form.replace('/A', '')));

  const byEnd: Record<string, Map<string, Entry>> = {};
  for (const k of flowKeys) byEnd[k] = new Map(annualSeries(entries[k]).map((e) => [e.end, e]));

  const narrowTagsUsed: Financials['narrowTagsUsed'] = [];
  const annual: AnnualRow[] = anchor.slice(-maxYears).map((a) => {
    const row = { label: fyLabel(a.end), start: a.start!, end: a.end } as AnnualRow;
    for (const k of flowKeys) {
      const e = byEnd[k].get(a.end);
      (row as unknown as Record<string, Fig | null>)[k] = e ? toFig(e, urlFor) : null;
      if (e && NARROW_TAGS[e.tag] && !narrowTagsUsed.some((n) => n.item === k)) narrowTagsUsed.push({ item: k, tag: e.tag, note: NARROW_TAGS[e.tag] });
    }
    return row;
  });

  // Latest periodic period end across the main statements - tells ttm() whether an
  // interim report exists after the last annual.
  const periodicEnds = [...entries.ocf, ...entries.revenue, ...entries.netIncome]
    .filter((e) => e.start && PERIODIC_FORMS.test(e.form))
    .map((e) => e.end);
  const latestPeriodicEnd = periodicEnds.length ? periodicEnds.sort().at(-1)! : null;

  const ttmOf = (k: FlowKey) => ttm(entries[k], urlFor, latestPeriodicEnd, anchor.at(-1)?.end ?? null);
  const ttmBlock = {
    ocf: ttmOf('ocf'),
    capex: ttmOf('capex'),
    revenue: ttmOf('revenue'),
    netIncome: ttmOf('netIncome'),
    sbc: ttmOf('sbc'),
    financeLeasePrincipal: ttmOf('financeLeasePrincipal'),
    financeLeaseAssetsObtained: ttmOf('financeLeaseAssetsObtained'),
    dAndA: ttmOf('dAndA'),
  };

  // Quarters: the last eight with at least revenue or cash flow.
  const qMaps = {
    revenue: quarterly(entries.revenue, urlFor),
    netIncome: quarterly(entries.netIncome, urlFor),
    ocf: quarterly(entries.ocf, urlFor),
    capex: quarterly(entries.capex, urlFor),
  };
  const qEnds = [...new Set([...qMaps.revenue.keys(), ...qMaps.ocf.keys()])].sort().slice(-8);
  const quarters: QuarterRow[] = qEnds.map((end) => {
    const any = qMaps.ocf.get(end) ?? qMaps.revenue.get(end)!;
    const fyEnd = annual.find((a) => a.end >= end && Date.parse(a.end) - Date.parse(end) < 366 * DAY)?.end;
    const qNum = fyEnd ? 4 - Math.round((Date.parse(fyEnd) - Date.parse(end)) / (91.3 * DAY)) : null;
    const fyName = fyEnd ? fyLabel(fyEnd) : `FY${fyLabel(addDays(annual.at(-1)?.end ?? end, 365)).slice(2)}`;
    return {
      label: qNum && qNum >= 1 && qNum <= 4 ? `Q${qNum} ${fyName}` : `Quarter to ${end}`,
      start: any.src.start ?? '',
      end,
      revenue: qMaps.revenue.get(end) ?? null,
      netIncome: qMaps.netIncome.get(end) ?? null,
      ocf: qMaps.ocf.get(end) ?? null,
      capex: qMaps.capex.get(end) ?? null,
    };
  });
  // Label quarters after the last fiscal year as belonging to the next one.
  const lastFyEnd = annual.at(-1)?.end;
  if (lastFyEnd) {
    const nextFy = fyLabel(addDays(lastFyEnd, 365));
    for (const q of quarters) {
      if (q.end > lastFyEnd) {
        const n = Math.round((Date.parse(q.end) - Date.parse(lastFyEnd)) / (91.3 * DAY));
        q.label = `Q${n} ${nextFy}`;
      }
    }
  }

  const balance = buildBalance(facts, urlFor);

  // Share counts: the diluted weighted average of the most recent period (quarter or
  // year), and the latest cover-page count.
  const dil = durations(entries.dilutedShares).sort((a, b) => a.end.localeCompare(b.end) || days(a) - days(b));
  const latestDilEntry = dil.length ? dil.filter((e) => e.end === dil.at(-1)!.end).sort((a, b) => days(a) - days(b))[0] : null;
  const cover = instants(collect(facts, TAGS.coverShares, 'shares')).at(-1) ?? null;

  const unusual = buildUnusual(facts, urlFor, annual);

  return {
    annual,
    quarters,
    ttm: ttmBlock,
    balance,
    latestDiluted: latestDilEntry ? toFig(latestDilEntry, urlFor) : null,
    coverShares: cover ? toFig(cover, urlFor) : null,
    unusual,
    annualForms,
    latestPeriodicEnd,
    narrowTagsUsed,
  };
}

/**
 * The balance sheet at one date. Every item is read at the latest date for which cash
 * is reported; an item reported only at an earlier date is excluded and listed rather
 * than silently mixed in from another period.
 */
export function buildBalance(facts: CompanyFacts, urlFor: UrlFor): BalanceSheet {
  const keys = [
    'cash', 'shortTermInvestments', 'longTermInvestments', 'shortTermDebt', 'longTermDebt',
    'operatingLeaseLiabilities', 'financeLeaseLiabilities', 'equity', 'goodwill', 'totalAssets',
  ] as const;
  const series = Object.fromEntries(keys.map((k) => [k, instants(collect(facts, TAGS[k], 'USD'))])) as Record<(typeof keys)[number], Entry[]>;
  const asOf = series.cash.at(-1)?.end ?? series.totalAssets.at(-1)?.end ?? null;
  const misaligned: { item: string; end: string }[] = [];
  const at = (k: (typeof keys)[number]): Fig | null => {
    if (!asOf) return null;
    const exact = series[k].find((e) => e.end === asOf);
    if (exact) return toFig(exact, urlFor);
    const latest = series[k].at(-1);
    // Only report a misalignment for an item the filer has reported recently; a tag
    // abandoned years ago is simply not part of the current balance sheet.
    if (latest && Date.parse(asOf) - Date.parse(latest.end) < 800 * DAY) misaligned.push({ item: k, end: latest.end });
    return null;
  };
  // Short-term debt: the chain mixes current maturities of long-term debt with other
  // short borrowings. Where the same date carries both, they are separate lines and
  // both count; commercial paper likewise.
  const stdParts = ['LongTermDebtCurrent', 'ShortTermBorrowings', 'CommercialPaper', 'DebtCurrent'];
  let shortTermDebt: Fig | null = null;
  if (asOf) {
    const parts = stdParts
      .map((t) => instants(collect(facts, [t], 'USD')).find((e) => e.end === asOf))
      .filter((e): e is Entry => !!e && e.val !== 0);
    // DebtCurrent is itself a total; if present, use it alone.
    const total = parts.find((p) => p.tag === 'DebtCurrent');
    const use = total ? [total] : parts;
    if (use.length === 1) shortTermDebt = toFig(use[0], urlFor);
    else if (use.length > 1) {
      const f = toFig(use[0], urlFor, `Sum of ${use.map((u) => u.tag).join(' + ')} at ${asOf}.`);
      shortTermDebt = { ...f, value: use.reduce((t, u) => t + u.val, 0) };
    } else {
      const zeroOrNone = stdParts.some((t) => instants(collect(facts, [t], 'USD')).some((e) => e.end === asOf));
      if (!zeroOrNone) at('shortTermDebt');
    }
  }
  return {
    asOf,
    cash: at('cash'),
    shortTermInvestments: at('shortTermInvestments'),
    longTermInvestments: at('longTermInvestments'),
    shortTermDebt,
    longTermDebt: at('longTermDebt'),
    operatingLeaseLiabilities: at('operatingLeaseLiabilities'),
    financeLeaseLiabilities: at('financeLeaseLiabilities'),
    equity: at('equity'),
    goodwill: at('goodwill'),
    totalAssets: at('totalAssets'),
    misaligned,
  };
}

// Items that are frequently one-off or volatile. Listing them is not a judgment that
// they are one-off: recurrence over the last five years is shown beside each.
const UNUSUAL: { id: string; label: string; tags: string[]; chargeSign: 1 | -1; note: string }[] = [
  { id: 'goodwill-impairment', label: 'Goodwill impairment', tags: ['GoodwillImpairmentLoss'], chargeSign: 1, note: 'Non-cash write-down of past acquisitions. Recurring impairments suggest acquisitions are destroying value.' },
  { id: 'asset-impairment', label: 'Asset impairment', tags: ['AssetImpairmentCharges', 'ImpairmentOfLongLivedAssetsHeldForUse', 'ImpairmentOfIntangibleAssetsExcludingGoodwill'], chargeSign: 1, note: 'Non-cash write-down of assets.' },
  { id: 'restructuring', label: 'Restructuring charges', tags: ['RestructuringCharges', 'RestructuringCosts', 'RestructuringAndRelatedCostIncurredCost', 'SeveranceCosts1'], chargeSign: 1, note: 'Often recurs at large companies; only exclude if genuinely exceptional.' },
  { id: 'investment-gains', label: 'Gains/losses on investments', tags: ['GainLossOnInvestments', 'EquitySecuritiesFvNiGainLoss', 'MarketableSecuritiesRealizedGainLoss'], chargeSign: -1, note: 'Mark-to-market and disposal gains are volatile and not operating earnings.' },
  { id: 'disposal-gains', label: 'Gains/losses on disposals', tags: ['GainLossOnSaleOfPropertyPlantEquipment', 'GainLossOnDispositionOfAssets1', 'DisposalGroupNotDiscontinuedOperationGainLossOnDisposal'], chargeSign: -1, note: 'Proceeds from selling assets are not repeatable earnings.' },
  { id: 'litigation', label: 'Litigation settlements', tags: ['LitigationSettlementExpense', 'LossContingencyLossInPeriod'], chargeSign: 1, note: 'Legal costs recur for some businesses; check the disclosure.' },
  { id: 'debt-extinguishment', label: 'Gain/loss on debt extinguishment', tags: ['GainsLossesOnExtinguishmentOfDebt'], chargeSign: -1, note: 'Financing event, not operating performance.' },
  { id: 'discontinued', label: 'Discontinued operations', tags: ['IncomeLossFromDiscontinuedOperationsNetOfTax'], chargeSign: -1, note: 'Already after tax; reported EPS may include it.' },
];

function buildUnusual(facts: CompanyFacts, urlFor: UrlFor, annual: AnnualRow[]): UnusualItem[] {
  const out: UnusualItem[] = [];
  const recent = annual.slice(-5);
  for (const u of UNUSUAL) {
    const series = annualSeries(collect(facts, u.tags, 'USD'));
    const map = new Map(series.map((e) => [e.end, e]));
    const byYear = recent.map((a) => ({ label: a.label, fig: map.get(a.end) ? toFig(map.get(a.end)!, urlFor) : null }));
    const present = byYear.filter((y) => y.fig && y.fig.value !== 0).length;
    if (!present) continue;
    // Only list items that are material in at least one year: over 2% of pre-tax income.
    const material = byYear.some((y, i) => {
      const pti = recent[i].pretaxIncome?.value;
      return y.fig && pti && Math.abs(y.fig.value) > 0.02 * Math.abs(pti);
    });
    if (!material) continue;
    out.push({
      id: u.id,
      label: u.label,
      tag: series.at(-1)?.tag ?? u.tags[0],
      chargeSign: u.chargeSign,
      byYear,
      recurrence: { present, of: byYear.length },
      note: u.note,
    });
  }
  return out;
}


/**
 * Figures for a bank or an insurer, per fiscal year of `annual` and at the latest
 * balance-sheet date. Flows are matched to each fiscal year exactly; balance items to
 * the year end (within a week). Intangibles are finite-lived plus indefinite-lived when
 * the filer reports them separately rather than as one total.
 */
export function buildFinancialData(facts: CompanyFacts, urlFor: UrlFor, kind: 'bank' | 'insurer', annual: { label: string; end: string }[]): import('../dataset').FinancialData {
  const flowKeys = ['netIncome', 'netIncomeCommon', 'netInterestIncome', 'provisions', 'nonInterestIncome', 'nonInterestExpense', 'premiumsEarned', 'claims', 'netInvestmentIncome', 'investmentGains'] as const;
  const stockKeys = ['equity', 'preferred', 'goodwill', 'intangibles', 'indefiniteIntangibles', 'totalAssets', 'loans', 'deposits'] as const;
  const flows = Object.fromEntries(flowKeys.map((k) => [k, new Map(annualSeries(collect(facts, TAGS[k], 'USD')).map((e) => [e.end, e]))])) as Record<(typeof flowKeys)[number], Map<string, Entry>>;
  const stocks = Object.fromEntries(stockKeys.map((k) => [k, instants(collect(facts, TAGS[k], 'USD'))])) as Record<(typeof stockKeys)[number], Entry[]>;
  const at = (k: (typeof stockKeys)[number], end: string): Entry | null => stocks[k].find((e) => near(e.end, end, 7)) ?? null;
  const fig = (e: Entry | null | undefined): Fig | null => (e ? toFig(e, urlFor) : null);
  const intangiblesAt = (end: string): Fig | null => {
    const total = at('intangibles', end);
    const indefinite = at('indefiniteIntangibles', end);
    if (total && total.tag === 'IntangibleAssetsNetExcludingGoodwill') return fig(total);
    if (total && indefinite) return { ...toFig(total, urlFor), value: total.val + indefinite.val, derivation: `Finite-lived (${total.tag}) plus indefinite-lived (${indefinite.tag}) intangible assets.` };
    return fig(total ?? indefinite);
  };
  const years = annual.map((a) => ({
    label: a.label,
    end: a.end,
    netIncome: fig(flows.netIncome.get(a.end)),
    netIncomeCommon: fig(flows.netIncomeCommon.get(a.end)),
    equity: fig(at('equity', a.end)),
    preferred: fig(at('preferred', a.end)),
    goodwill: fig(at('goodwill', a.end)),
    intangibles: intangiblesAt(a.end),
    totalAssets: fig(at('totalAssets', a.end)),
    netInterestIncome: fig(flows.netInterestIncome.get(a.end)),
    provisions: fig(flows.provisions.get(a.end)),
    nonInterestIncome: fig(flows.nonInterestIncome.get(a.end)),
    nonInterestExpense: fig(flows.nonInterestExpense.get(a.end)),
    loans: fig(at('loans', a.end)),
    deposits: fig(at('deposits', a.end)),
    premiumsEarned: fig(flows.premiumsEarned.get(a.end)),
    claims: fig(flows.claims.get(a.end)),
    netInvestmentIncome: fig(flows.netInvestmentIncome.get(a.end)),
    investmentGains: fig(flows.investmentGains.get(a.end)),
  }));
  const asOf = stocks.equity.at(-1)?.end ?? null;
  // Quarterly reports often omit goodwill or intangibles; carry the year-end figure
  // forward rather than treat them as zero, and say so.
  const carry = (latestFig: Fig | null, k: 'preferred' | 'goodwill' | 'intangibles'): Fig | null => {
    if (latestFig || !asOf) return latestFig;
    const prior = [...years].reverse().find((y) => y[k] && y.end <= asOf)?.[k] ?? null;
    return prior ? { ...prior, derivation: `${prior.derivation ? prior.derivation + ' ' : ''}Not reported at ${asOf}; the year-end figure at ${prior.src.end} is used.` } : null;
  };
  return {
    kind,
    years,
    latest: {
      asOf,
      equity: asOf ? fig(at('equity', asOf)) : null,
      preferred: carry(asOf ? fig(at('preferred', asOf)) : null, 'preferred'),
      goodwill: carry(asOf ? fig(at('goodwill', asOf)) : null, 'goodwill'),
      intangibles: carry(asOf ? intangiblesAt(asOf) : null, 'intangibles'),
    },
  };
}
