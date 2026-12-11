import 'server-only';

// An assessment dataset from figures read out of an annual report.
//
// The confirmed figures become facts in the same shape the SEC provides, under the
// form name "Annual report", and go through the same pipeline as a filing: converted
// to US dollars at one current rate and assembled into annual rows, the balance sheet,
// share counts and data-quality flags. The price is the home listing's, converted to
// US dollars at the same kind of rate.

import { AR_FIELDS, arFieldOf, type ArExtraction, type ArFigure, type ArListing } from '@/lib/annual-report';
import type { Dataset, PriceQuote } from '@/lib/dataset';
import { assembleDataset } from '../build';
import { restateFacts } from '../foreign';
import { getFx, getListingQuote } from '../market';
import { isStale } from '../price';
import type { CompanyFacts, RawFact } from '../xbrl';

/** Our field -> the tag the pipeline reads (first-choice tags in xbrl.ts chains). */
const TAG: Record<string, { ns: 'ifrs-full' | 'dei'; tag: string }> = {
  revenue: { ns: 'ifrs-full', tag: 'Revenue' },
  operatingIncome: { ns: 'ifrs-full', tag: 'ProfitLossFromOperatingActivities' },
  pretaxIncome: { ns: 'ifrs-full', tag: 'ProfitLossBeforeTax' },
  incomeTax: { ns: 'ifrs-full', tag: 'IncomeTaxExpenseContinuingOperations' },
  netIncome: { ns: 'ifrs-full', tag: 'ProfitLossAttributableToOwnersOfParent' },
  epsDiluted: { ns: 'ifrs-full', tag: 'DilutedEarningsLossPerShare' },
  dilutedShares: { ns: 'ifrs-full', tag: 'AdjustedWeightedAverageShares' },
  sharesOutstanding: { ns: 'dei', tag: 'EntityCommonStockSharesOutstanding' },
  ocf: { ns: 'ifrs-full', tag: 'CashFlowsFromUsedInOperatingActivities' },
  capex: { ns: 'ifrs-full', tag: 'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities' },
  sbc: { ns: 'ifrs-full', tag: 'AdjustmentsForSharebasedPayments' },
  dAndA: { ns: 'ifrs-full', tag: 'DepreciationAndAmortisationExpense' },
  dividendsPaid: { ns: 'ifrs-full', tag: 'DividendsPaidClassifiedAsFinancingActivities' },
  buybacks: { ns: 'ifrs-full', tag: 'PaymentsToAcquireOrRedeemEntitysShares' },
  leasePrincipal: { ns: 'ifrs-full', tag: 'PaymentsOfLeaseLiabilitiesClassifiedAsFinancingActivities' },
  interestExpense: { ns: 'ifrs-full', tag: 'FinanceCosts' },
  dividendsPerShare: { ns: 'ifrs-full', tag: 'DividendsRecognisedAsDistributionsToOwnersPerShare' },
  cash: { ns: 'ifrs-full', tag: 'CashAndCashEquivalents' },
  shortTermDebt: { ns: 'ifrs-full', tag: 'CurrentBorrowings' },
  longTermDebt: { ns: 'ifrs-full', tag: 'NoncurrentBorrowings' },
  leaseLiabilities: { ns: 'ifrs-full', tag: 'LeaseLiabilities' },
  equity: { ns: 'ifrs-full', tag: 'EquityAttributableToOwnersOfParent' },
  goodwill: { ns: 'ifrs-full', tag: 'Goodwill' },
  intangibles: { ns: 'ifrs-full', tag: 'IntangibleAssetsOtherThanGoodwill' },
  totalAssets: { ns: 'ifrs-full', tag: 'Assets' },
};
for (const f of AR_FIELDS) if (!TAG[f.key]) throw new Error(`No tag for annual report field ${f.key}`);

/** Accession id for a figure: carries the page so its link can open at that page. */
const accnOf = (ex: ArExtraction, f: ArFigure) => `ar:${ex.id}:${f.file ? `${ex.files.findIndex((x) => x.name === f.file)}:` : ''}${f.page}`;

/** The figures (verified or entered by hand) as SEC-style company facts in the reporting currency. */
export function factsFromExtraction(ex: ArExtraction): CompanyFacts {
  const facts: CompanyFacts = { cik: 0, entityName: ex.company, facts: { 'ifrs-full': {}, dei: {} } };
  const filed = ex.readAt.slice(0, 10);
  for (const f of ex.figures) {
    if (f.status === 'unverified' || f.value === null) continue;
    const meta = arFieldOf(f.field);
    const t = TAG[f.field];
    if (!meta || !t) continue;
    const year = ex.years.find((y) => y.periodEnd === f.periodEnd);
    const unit = meta.kind === 'shares' ? 'shares' : meta.kind === 'perShare' ? `${ex.currency}/shares` : ex.currency;
    const fy = Number(f.periodEnd.slice(0, 4));
    const fact: RawFact = {
      ...(meta.kind === 'flow' || meta.kind === 'perShare' || f.field === 'dilutedShares'
        ? { start: year?.periodStart ?? oneYearBefore(f.periodEnd) }
        : {}),
      end: f.periodEnd,
      val: f.value,
      accn: accnOf(ex, f),
      fy,
      fp: 'FY',
      form: 'Annual report',
      filed,
    };
    const bucket = (facts.facts[t.ns][t.tag] ??= { label: meta.label, units: {} });
    (bucket.units[unit] ??= []).push(fact);
  }
  return facts;
}

function oneYearBefore(end: string) {
  const d = new Date(`${end}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** The listing's price in US dollars. A failed quote is returned with the reason, never thrown. */
export async function listingQuoteUsd(listing: ArListing): Promise<PriceQuote> {
  const fetchedAt = new Date().toISOString();
  const base: PriceQuote = {
    price: null, currency: null, asOf: null, provider: 'CNBC', providerNote: 'Free, unofficial source; usually delayed about 15 minutes in market hours.',
    exchange: listing.exchange, stale: true, staleReason: null, fetchedAt, error: null, splits: [],
  };
  try {
    const q = await getListingQuote(listing.symbol);
    const fx = q.currency === 'USD' ? { perUsd: 1, date: null, source: '' } : await getFx(q.currency);
    if (!fx.perUsd) throw new Error(`No exchange rate for ${q.currency}.`);
    const asOf = q.lastDate ? `${q.lastDate}T16:30:00.000Z` : null;
    const staleReason = isStale(asOf);
    return {
      ...base,
      price: q.price / fx.perUsd,
      currency: 'USD',
      asOf,
      exchange: q.exchange ?? listing.exchange,
      provider: q.currency === 'USD' ? 'CNBC' : `CNBC, converted from ${q.currency}`,
      providerNote:
        q.currency === 'USD'
          ? base.providerNote
          : `${listing.symbol} last traded at ${q.currency} ${q.price.toFixed(2)}, converted at ${fx.perUsd.toPrecision(5)} ${q.currency} per USD (${fx.source}${fx.date ? `, ${fx.date}` : ''}). Delayed about 15 minutes in market hours.`,
      stale: !!staleReason,
      staleReason,
    };
  } catch (e) {
    return { ...base, error: (e as Error).message, staleReason: 'No current price is available.' };
  }
}

/** Builds the dataset from confirmed figures and a price. Throws if the currency cannot be converted. */
export async function datasetFromAnnualReport(ex: ArExtraction, listing: ArListing, price?: PriceQuote): Promise<Dataset> {
  const fx = ex.currency === 'USD' ? { perUsd: 1, date: null, source: '' } : await getFx(ex.currency);
  if (!fx.perUsd) throw new Error(`No exchange rate is available for ${ex.currency}, so the figures cannot be converted to US dollars.`);
  const quote = price ?? (await listingQuoteUsd(listing));
  return assembleArDataset(ex, listing, quote, { perUsd: fx.perUsd, asOf: fx.date, source: fx.source });
}

/** Pure assembly, for tests and for datasetFromAnnualReport. */
export function assembleArDataset(ex: ArExtraction, listing: ArListing, price: PriceQuote, fx: { perUsd: number; asOf: string | null; source: string }): Dataset {
  const facts = restateFacts(factsFromExtraction(ex), ex.currency, fx.perUsd, 1);
  const latestEnd = ex.years[0]?.periodEnd ?? null;
  const url = ex.sourceUrl ?? '';
  const ds = assembleDataset({
    ticker: listing.symbol,
    match: { name: ex.company, ticker: listing.symbol },
    cik: 0,
    subs: null,
    facts,
    price,
    foreign: { currency: ex.currency, perUsd: fx.perUsd, rateAsOf: fx.asOf, rateSource: fx.source, adsRatio: 1, ratioFound: true, is20F: false },
    urlFor: (accn) => {
      const page = accn.split(':').at(-1);
      return url ? `${url}${page ? `#page=${page}` : ''}` : '';
    },
  });
  const report = { form: `Annual report${latestEnd ? ` ${latestEnd.slice(0, 4)}` : ''} (read)`, filed: ex.readAt.slice(0, 10), reportDate: latestEnd, accn: `ar:${ex.id}`, url };
  const unverified = ex.figures.filter((f) => f.status === 'unverified').length;
  return {
    ...ds,
    identity: { ...ds.identity, name: ex.company, cik: 0, exchange: listing.exchange, edgarUrl: url },
    route: ds.route.supported
      ? {
          ...ds.route,
          label: 'Operating company (from the annual report)',
          reason: 'Figures were read from the uploaded annual report and checked against its pages. Assessed with the operating-company method; banks, insurers and property companies are not yet supported from an uploaded report.',
        }
      : ds.route,
    latestAnnualFiling: report,
    latestFiling: report,
    sources: [
      { label: `Annual report: ${ex.files.map((f) => f.name).join(', ')}${url ? '' : ' (uploaded; no link given)'}`, url },
    ],
    flags: [
      {
        severity: 'caution',
        code: 'annual-report-upload',
        message: `Figures were read from the uploaded annual report by AI (${ex.model}) and each was checked against the page it came from, then confirmed by ${ex.readBy.split('@')[0]}. Only annual figures are available, so there is no trailing-twelve-month update between reports.${unverified ? ` ${unverified} figure${unverified > 1 ? 's' : ''} could not be checked and ${unverified > 1 ? 'were' : 'was'} left out.` : ''}`,
      },
      ...(latestEnd && Date.now() - Date.parse(latestEnd) > 15 * 30.4 * 86_400_000
        ? [{ severity: 'caution' as const, code: 'annual-report-age', message: `The latest figures are for the year to ${latestEnd}. A newer annual report may be out: upload it to update the assessment.` }]
        : []),
      ...ex.checks.map((c) => ({ severity: 'caution' as const, code: 'annual-report-check', message: c })),
      ...ds.flags.filter((f) => !['annual-not-in-data', 'filing-age', 'ttm-fallback-ocf', 'ttm-fallback-capex', 'ttm-fallback-revenue', 'ttm-fallback-netIncome'].includes(f.code)),
    ],
    origin: { kind: 'annual-report', extraction: ex, listing },
  };
}
