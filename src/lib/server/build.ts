import 'server-only';

// Assemble the dataset for one ticker: identity, route, financials, balance sheet,
// share count, unusual items, data-quality flags and the current price.

import { DATASET_SCHEMA, type AnnualRow, type DataFlag, type Dataset, type Fig, type FilingRef, type PriceQuote } from '../dataset';
import { classify } from './classify';
import { cacheGet, cacheSet } from './db';
import { getQuote } from './price';
import { companyFacts, filingUrl, findFilingEntity, lookupTicker, submissions, urlResolver, type Submissions } from './sec';
import { buildFinancialData, buildFinancials, TAGS, unitsFor, type CompanyFacts } from './xbrl';
import { fetchWithRetry } from './http';
import { filingRate, impliedAdsRatio, reportingCurrencyOf, restateFacts } from './foreign';
import { getFxPerUsd } from './price';

const HOUR = 3_600_000;

export class TickerNotFound extends Error {}

function latestFiling(subs: Submissions | null, cik: number, forms: RegExp): FilingRef | null {
  if (!subs) return null;
  const r = subs.filings.recent;
  for (let i = 0; i < r.form.length; i++) {
    if (forms.test(r.form[i])) {
      return {
        form: r.form[i],
        filed: r.filingDate[i],
        reportDate: r.reportDate[i] || null,
        accn: r.accessionNumber[i],
        url: filingUrl(cik, r.accessionNumber[i], r.primaryDocument[i]),
      };
    }
  }
  return null;
}

/** Split factor for splits after a figure was filed (its per-share values pre-date them). */
function splitFactorAfter(filed: string, splits: PriceQuote['splits']) {
  return splits.filter((s) => s.date > filed).reduce((f, s) => f * s.ratio, 1);
}

function adjustPerShare(fig: Fig | null, splits: PriceQuote['splits'], kind: 'perShare' | 'shares'): Fig | null {
  if (!fig) return fig;
  const f = splitFactorAfter(fig.src.filed, splits);
  if (f === 1) return fig;
  return {
    ...fig,
    value: kind === 'perShare' ? fig.value / f : fig.value * f,
    derivation: `Adjusted for ${f}-for-1 stock split(s) after this figure was filed (${fig.src.filed}); reported value ${fig.value}.`,
  };
}

export async function buildDataset(tickerIn: string, opts: { refresh?: boolean } = {}): Promise<Dataset> {
  const ticker = tickerIn.trim().toUpperCase();
  const key = `dataset:v${DATASET_SCHEMA}:${ticker}`;
  if (!opts.refresh) {
    const cached = await cacheGet<Dataset>(key, 6 * HOUR);
    if (cached?.fresh) return { ...cached.value, price: await getQuote(ticker) };
  }

  const match = await lookupTicker(ticker);
  if (!match) throw new TickerNotFound(`${ticker} is not in the SEC's list of company tickers. For a company that doesn't file with the SEC, use "Upload its annual report" below.`);

  let cik = match.cik;
  let subs = await submissions(cik).catch(() => null);
  let facts: CompanyFacts | null = await companyFacts(cik);
  const flags: DataFlag[] = [];

  // Listing entity with no annual history: look for the registrant that files it.
  const hasAnnual = (f: CompanyFacts | null) => !!f && buildFinancials(f, (a) => a).annual.length > 0;
  if (facts && !hasAnnual(facts)) {
    const alt = await findFilingEntity(match.name, cik);
    if (alt) {
      const altFacts = await companyFacts(alt.cik);
      if (hasAnnual(altFacts)) {
        flags.push({
          severity: 'caution',
          code: 'registrant-substituted',
          message: `${ticker} maps to ${match.name} (CIK ${cik}), which has no annual report history. Figures are taken from ${alt.name} (CIK ${alt.cik}), the registrant that files them.`,
        });
        cik = alt.cik;
        facts = altFacts;
        subs = await submissions(cik).catch(() => subs);
      }
    }
  }

  const price = await getQuote(ticker);

  // Foreign filers and non-USD reporters: restate in USD and per US share.
  let foreign: ForeignInfo | null = null;
  if (facts) {
    const currency = reportingCurrencyOf(facts);
    const formsOf = (f: CompanyFacts) => buildFinancials(f, (a) => a).annualForms;
    const is20F = [...formsOf(facts)].some((f) => /^(20-F|40-F)/.test(f)) || (subs?.filings.recent.form ?? []).some((f) => /^(20-F|40-F)/.test(f));
    if (currency && (currency !== 'USD' || is20F)) {
      let rate: { perUsd: number; asOf: string | null; source: string } | null = null;
      if (currency === 'USD') rate = { perUsd: 1, asOf: null, source: '' };
      else {
        const fx = await getFxPerUsd(currency);
        if (fx.rate) rate = { perUsd: fx.rate, asOf: fx.asOf, source: fx.provider };
        else {
          const own = filingRate(facts, currency);
          if (own) rate = { perUsd: own.perUsd, asOf: own.asOf, source: 'the USD convenience translation in the filing' };
        }
      }
      let ratio = 1;
      let ratioFound = !is20F;
      if (is20F && rate) {
        const raw = buildFinancials(facts, (a) => a);
        const ordinary = raw.latestDiluted?.value ?? raw.coverShares?.value ?? null;
        const mcap = await providerMarketCap(ticker);
        const r = ordinary && price.price && mcap ? impliedAdsRatio(ordinary, price.price, mcap) : null;
        if (r) { ratio = r; ratioFound = true; }
      }
      if (rate) {
        facts = restateFacts(facts, currency, rate.perUsd, ratio);
        foreign = { currency, perUsd: rate.perUsd, rateAsOf: rate.asOf, rateSource: rate.source, adsRatio: ratio, ratioFound, is20F, ifrs: !!facts.facts['ifrs-full'] };
      } else {
        foreign = { currency, perUsd: null, rateAsOf: null, rateSource: '', adsRatio: 1, ratioFound: false, is20F, ifrs: !!facts.facts['ifrs-full'] };
      }
    }
  }

  // Some filers (Berkshire Hathaway, for one) report no share count in standard tags.
  // The provider's market capitalisation then gives an implied count.
  const fin0 = facts ? buildFinancials(facts, (a) => a) : null;
  const marketCap = fin0 && !fin0.latestDiluted && !currentCover(fin0) ? await providerMarketCap(ticker) : null;
  const dataset = assembleDataset({ ticker, match, cik, subs, facts, price, extraFlags: flags, marketCap, foreign });
  await cacheSet(key, dataset);
  return dataset;
}


/** The cover-page share count, unless it is years older than the latest report (a filer that stopped tagging it). */
function currentCover(fin: ReturnType<typeof buildFinancials> | null) {
  const c = fin?.coverShares ?? null;
  if (!c || !fin?.latestPeriodicEnd) return c;
  return Date.parse(fin.latestPeriodicEnd) - Date.parse(c.src.end) > 400 * 86_400_000 ? null : c;
}

async function providerMarketCap(ticker: string): Promise<number | null> {
  try {
    const res = await fetchWithRetry(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/summary?assetclass=stocks`, {
      provider: 'Nasdaq',
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) Chrome/124', Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
      retries: 1,
      timeoutMs: 10_000,
    });
    const v = (await res.json())?.data?.summaryData?.MarketCap?.value as string | undefined;
    const n = v ? Number(v.replace(/[$,]/g, '')) : NaN;
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

export interface ForeignInfo {
  /** Currency the statements are in. */
  currency: string;
  /** Units of that currency per USD; null when no rate could be found (figures not converted). */
  perUsd: number | null;
  rateAsOf: string | null;
  rateSource: string;
  /** Ordinary shares per US-listed share. */
  adsRatio: number;
  /** False when the ratio could not be worked out and 1 was assumed. */
  ratioFound: boolean;
  is20F: boolean;
  /** Statements under IFRS rather than US accounting. */
  ifrs?: boolean;
}

/** Pure assembly from already-fetched inputs; used by buildDataset and by tests. */
export function assembleDataset(input: {
  ticker: string;
  match: { name: string; ticker: string };
  cik: number;
  subs: Submissions | null;
  facts: CompanyFacts | null;
  price: PriceQuote;
  extraFlags?: DataFlag[];
  now?: number;
  /** Provider market capitalisation, used only when the filings report no share count. */
  marketCap?: number | null;
  /** Set when facts were restated from a foreign filing (already applied to `facts`). */
  foreign?: ForeignInfo | null;
  /** Link for a fact's accession, when the facts are not from SEC filings. */
  urlFor?: (accn: string) => string;
}): Dataset {
  const { ticker, match, cik, subs, facts, price } = input;
  const flags: DataFlag[] = [...(input.extraFlags ?? [])];
  const urlFor = input.urlFor ?? urlResolver(cik, subs);
  const fin = facts ? buildFinancials(facts, urlFor) : null;

  const usdUnits = facts ? unitsFor(facts, [...TAGS.revenue, ...TAGS.ocf, ...TAGS.netIncome]) : [];
  const nonUsd = usdUnits.filter((u) => u !== 'USD');
  const fx = input.foreign ?? null;
  const reportingCurrency = fx ? fx.currency : usdUnits.includes('USD') ? 'USD' : (nonUsd[0] ?? null);
  const restated = !!fx && fx.perUsd !== null;

  const route = classify({
    foreignRestated: restated,
    sic: subs?.sic ?? null,
    sicDescription: subs?.sicDescription ?? null,
    facts,
    annualForms: fin?.annualForms ?? new Set(),
    usdReported: reportingCurrency === 'USD' || restated,
    entityType: subs?.entityType ?? null,
  });

  if (fx && restated) {
    const n = (v: number) => (v >= 100 ? v.toFixed(2) : v.toPrecision(4));
    if (fx.currency !== 'USD')
      flags.push({
        severity: 'caution',
        code: 'currency-converted',
        message: `The company reports in ${fx.currency}. Every figure is converted to US dollars at one rate, ${n(fx.perUsd!)} ${fx.currency} per USD (${fx.rateSource}${fx.rateAsOf ? `, ${fx.rateAsOf.slice(0, 10)}` : ''}), so growth rates and ratios are as reported, but past years are not at the rates of the time. A change in the exchange rate moves the US-dollar value even when the business does not change.`,
      });
    const ifrsNote = fx.ifrs ? ' Statements are under IFRS, whose line items do not match US accounting exactly (all leases, for example, are treated as debt).' : '';
    if (fx.is20F)
      flags.push({
        severity: fx.ratioFound ? 'caution' : 'material',
        code: 'depositary-ratio',
        message: fx.ratioFound
          ? fx.adsRatio === 1
            ? `Foreign filer (annual report on Form 20-F or 40-F). One US-listed share is one ordinary share, worked out from the market value.${ifrsNote}`
            : `Foreign filer (annual report on Form 20-F or 40-F). One US-listed share represents ${fx.adsRatio} ordinary shares, worked out from the market value; share counts and per-share figures are restated per US share. Check against the depositary's terms.${ifrsNote}`
          : `Foreign filer (annual report on Form 20-F or 40-F). The number of ordinary shares behind each US-listed share could not be worked out, so one-for-one is assumed. Per-share figures may be off by that ratio: check the depositary terms before relying on them.${ifrsNote}`,
      });
  }

  // Split-adjust per-share figures and share counts filed before a later split.
  const splits = price.splits;
  const annual: AnnualRow[] = (fin?.annual ?? []).map((a) => ({
    ...a,
    epsDiluted: adjustPerShare(a.epsDiluted, splits, 'perShare'),
    dividendsPerShare: adjustPerShare(a.dividendsPerShare, splits, 'perShare'),
    dilutedShares: adjustPerShare(a.dilutedShares, splits, 'shares'),
  }));
  const latestDiluted = adjustPerShare(fin?.latestDiluted ?? null, splits, 'shares');
  let coverPage = adjustPerShare(currentCover(fin), splits, 'shares');
  if (!latestDiluted && !coverPage && input.marketCap && price.price) {
    const implied = input.marketCap / price.price;
    coverPage = {
      value: implied,
      src: { tag: 'MarketCap', form: 'Nasdaq.com', accn: '', filed: price.fetchedAt.slice(0, 10), end: price.fetchedAt.slice(0, 10), url: `https://www.nasdaq.com/market-activity/stocks/${ticker.toLowerCase()}` },
      derivation: `Implied: market capitalisation ${(input.marketCap / 1e9).toFixed(1)}bn (Nasdaq.com) ÷ price ${price.price}. The filings report no share count in standard form.`,
    };
    flags.push({
      severity: 'caution',
      code: 'shares-implied',
      message: `The filings report no share count in standard form, so the share count (${(implied / 1e9).toFixed(3)}bn, in ${ticker} shares) is implied from the provider's market capitalisation divided by the price. Per-share figures (book value, earnings) depend on it; check against the latest report.`,
    });
  }
  const splitFactor = latestDiluted ? splitFactorAfter(fin!.latestDiluted!.src.filed, splits) : 1;

  const exIdx = subs?.tickers?.indexOf(match.ticker) ?? -1;
  const identity = {
    ticker,
    name: subs?.name ?? match.name,
    cik,
    exchange: exIdx >= 0 ? (subs?.exchanges?.[exIdx] ?? null) : (subs?.exchanges?.[0] ?? null),
    sic: subs?.sic ?? null,
    sicDescription: subs?.sicDescription ?? null,
    fiscalYearEnd: subs?.fiscalYearEnd ?? null,
    stateOfIncorporation: subs?.stateOfIncorporation ?? null,
    filerCategory: subs?.category ?? null,
    edgarUrl: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-&dateb=&owner=include&count=40`,
  };

  const latestAnnualFiling = latestFiling(subs, cik, /^(10-K|20-F|40-F)(\/A)?$/);
  const latest = latestFiling(subs, cik, /^(10-K|10-Q|20-F|40-F)(\/A)?$/);

  if (fin) {
    // Banks and insurers are not assessed on cash flow, capex or net debt, so caveats
    // about those would only be noise; the missing-facts check keeps earnings only.
    const notFinancial = new Set(['capex-step-up', 'finance-leases', 'negative-fcf', 'net-borrowing', 'returns-exceed-fcf']);
    for (const f of qualityFlags(annual, fin, price, latest, input.now)) {
      if (!route.financial) flags.push(f);
      else if (f.code === 'missing-facts') {
        // No standard diluted EPS is common (Berkshire reports per Class A share outside the
        // standard tags); EPS is then calculated from net income and the share count.
        if (!annual.at(-1)?.netIncome) flags.push({ ...f, message: `The latest annual filing (${annual.at(-1)!.label}) has no standard XBRL value for net income. Figures depending on it are shown as unavailable.` });
        else if (!annual.at(-1)?.epsDiluted)
          flags.push({ severity: 'info', code: 'eps-calculated', message: `No standard diluted EPS is filed for ${annual.at(-1)!.label}, so EPS is calculated from net income and the share count.` });
      } else if (!notFinancial.has(f.code) && !/^ttm-fallback-(ocf|capex)$/.test(f.code) && !f.code.startsWith('bs-misaligned') && !f.code.startsWith('narrow-')) flags.push(f);
    }
  }
  const lastRow = annual.at(-1);
  if (lastRow && latestAnnualFiling?.reportDate && latestAnnualFiling.reportDate > lastRow.end) {
    flags.push({
      severity: 'material',
      code: 'annual-not-in-data',
      message: `The latest annual report (${latestAnnualFiling.form} for the year to ${latestAnnualFiling.reportDate}, filed ${latestAnnualFiling.filed}) is not in the SEC's machine-readable data yet, so the figures stop at ${lastRow.label}. Earnings multiples compare today's price with older results; read the latest report before relying on them.`,
      sourceUrl: latestAnnualFiling.url,
    });
  }
  if (splitFactor !== 1) {
    flags.push({
      severity: 'info',
      code: 'split-adjusted',
      message: `Share counts and per-share figures filed before later stock splits have been adjusted by the split ratio (${splitFactor}×) so they are comparable with today's price.`,
    });
  }

  const sources = [
    { label: `SEC EDGAR filing index - ${identity.name}`, url: identity.edgarUrl },
    ...(latestAnnualFiling ? [{ label: `${latestAnnualFiling.form} filed ${latestAnnualFiling.filed} (period ${latestAnnualFiling.reportDate})`, url: latestAnnualFiling.url }] : []),
    ...(latest && latest.accn !== latestAnnualFiling?.accn ? [{ label: `${latest.form} filed ${latest.filed} (period ${latest.reportDate})`, url: latest.url }] : []),
    { label: 'SEC XBRL company facts (machine-readable financial statements)', url: `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json` },
  ];

  const empty = { value: null, through: null, method: 'unavailable' as const, explanation: 'No filings data.' };
  const dataset: Dataset = {
    schema: DATASET_SCHEMA,
    builtAt: new Date().toISOString(),
    identity,
    route,
    reportingCurrency,
    latestAnnualFiling,
    latestFiling: latest,
    annual,
    quarters: fin?.quarters ?? [],
    ttm: fin?.ttm ?? {
      ocf: empty, capex: empty, revenue: empty, netIncome: empty, sbc: empty,
      financeLeasePrincipal: empty, financeLeaseAssetsObtained: empty, dAndA: empty,
    },
    balance: fin?.balance ?? {
      asOf: null, cash: null, shortTermInvestments: null, longTermInvestments: null, shortTermDebt: null, longTermDebt: null,
      operatingLeaseLiabilities: null, financeLeaseLiabilities: null, equity: null, goodwill: null, totalAssets: null, misaligned: [],
    },
    shares: {
      latestDiluted,
      coverPage,
      splitAdjustment: splitFactor !== 1 ? { factor: splitFactor, note: `Adjusted for splits after ${fin!.latestDiluted!.src.filed}.` } : null,
    },
    unusual: fin?.unusual ?? [],
    flags,
    price,
    sources,
    fin: route.financial && facts ? buildFinancialData(facts, urlFor, route.financial, annual) : null,
  };
  return dataset;
}

const pct = (n: number) => `${(n * 100).toFixed(0)}%`;
const bn = (n: number) => `$${(n / 1e9).toFixed(1)}bn`;

export function qualityFlags(
  annual: AnnualRow[],
  fin: ReturnType<typeof buildFinancials>,
  price: PriceQuote,
  latest: FilingRef | null,
  now = Date.now(),
): DataFlag[] {
  const flags: DataFlag[] = [];
  const last = annual.at(-1);
  const threeBack = annual.at(-4);

  // Missing essentials
  if (last) {
    const missing = (['revenue', 'netIncome', 'epsDiluted', 'ocf', 'capex'] as const).filter((k) => !last[k]);
    if (missing.length) {
      flags.push({
        severity: 'material',
        code: 'missing-facts',
        message: `The latest annual filing (${last.label}) has no standard XBRL value for: ${missing.join(', ')}. Figures depending on them are shown as unavailable.`,
      });
    }
  } else {
    flags.push({ severity: 'material', code: 'no-annual', message: 'No annual financial statements could be read from the filings.' });
  }

  // TTM fallbacks
  for (const [k, t] of Object.entries(fin.ttm)) {
    if (t.method === 'fallback-fiscal-year' && ['ocf', 'capex', 'revenue', 'netIncome'].includes(k)) {
      flags.push({ severity: 'caution', code: `ttm-fallback-${k}`, message: `Trailing ${k}: ${t.explanation}` });
    }
  }

  // Price
  if (price.price === null) flags.push({ severity: 'material', code: 'price-unavailable', message: `No current price: ${price.error ?? 'provider returned nothing'}. Price-dependent figures are unavailable until one is entered manually.` });
  else if (price.stale) flags.push({ severity: 'caution', code: 'price-stale', message: `Price may be stale: ${price.staleReason}` });
  if (price.currency && price.currency !== 'USD') flags.push({ severity: 'material', code: 'price-currency', message: `Price is quoted in ${price.currency}, not USD.` });

  // Filing age
  if (latest) {
    const months = (now - Date.parse(latest.filed)) / (30.4 * 86_400_000);
    if (months > 5) flags.push({ severity: 'caution', code: 'filing-age', message: `The latest periodic filing (${latest.form}) was filed ${latest.filed}, about ${Math.round(months)} months ago. A newer report may be due.`, sourceUrl: latest.url });
  }

  if (last?.ocf && last.capex && threeBack?.ocf && threeBack.capex) {
    const now = last.capex.value / last.ocf.value;
    const then = threeBack.capex.value / threeBack.ocf.value;
    if (now - then > 0.15) {
      flags.push({
        severity: 'material',
        code: 'capex-step-up',
        message: `Capital spending has risen from ${pct(then)} of operating cash flow in ${threeBack.label} to ${pct(now)} in ${last.label} (${bn(threeBack.capex.value)} → ${bn(last.capex.value)}). Current free cash flow is depressed by this investment phase, so the choice of starting cash flow drives any valuation. Whether the spending earns an adequate return is a judgment, not something the filings answer.`,
        sourceUrl: last.capex.src.url,
      });
    }
  }
  if (last?.financeLeaseAssetsObtained && last.capex && last.financeLeaseAssetsObtained.value > 0.1 * last.capex.value) {
    flags.push({
      severity: 'caution',
      code: 'finance-leases',
      message: `${bn(last.financeLeaseAssetsObtained.value)} of assets were acquired under new finance leases in ${last.label}, on top of ${bn(last.capex.value)} of cash capex. That investment does not pass through capex, so OCF − capex overstates free cash flow unless it is deducted or the lease liabilities are counted as debt.`,
      sourceUrl: last.financeLeaseAssetsObtained.src.url,
    });
  }
  if (last?.sbc && last.ocf && last.ocf.value > 0 && last.sbc.value / last.ocf.value > 0.1) {
    flags.push({
      severity: 'caution',
      code: 'sbc',
      message: `Stock-based compensation was ${bn(last.sbc.value)} in ${last.label}, ${pct(last.sbc.value / last.ocf.value)} of operating cash flow. It is added back in OCF but is a real cost to shareholders through dilution or buybacks.`,
      sourceUrl: last.sbc.src.url,
    });
  }
  const recent3 = annual.slice(-3);
  const bigAcq = recent3.find((a) => a.acquisitions && a.ocf && a.acquisitions.value > 0.25 * Math.max(a.ocf.value, 1));
  if (bigAcq?.acquisitions && bigAcq.ocf) {
    flags.push({
      severity: 'caution',
      code: 'acquisitions',
      message: `Acquisitions of ${bn(bigAcq.acquisitions.value)} in ${bigAcq.label} (${pct(bigAcq.acquisitions.value / bigAcq.ocf.value)} of OCF). Growth may be bought rather than organic; free cash flow before acquisitions overstates cash available to shareholders if deals recur.`,
      sourceUrl: bigAcq.acquisitions.src.url,
    });
  }
  if (last?.dilutedShares && threeBack?.dilutedShares) {
    const cagr = (last.dilutedShares.value / threeBack.dilutedShares.value) ** (1 / 3) - 1;
    if (cagr > 0.02) {
      flags.push({
        severity: 'material',
        code: 'dilution',
        message: `Diluted share count has grown ${(cagr * 100).toFixed(1)}% a year over three years. Per-share results lag company-level growth by about that much.`,
        sourceUrl: last.dilutedShares.src.url,
      });
    } else if (cagr < -0.01) {
      flags.push({ severity: 'info', code: 'buybacks', message: `Diluted share count has fallen ${(-cagr * 100).toFixed(1)}% a year over three years.` });
    }
  }
  if (last?.ocf && last.capex) {
    const fcf = last.ocf.value - last.capex.value;
    const returned = (last.dividendsPaid?.value ?? 0) + (last.buybacks?.value ?? 0);
    if (returned > 0 && fcf > 0 && returned > 1.1 * fcf) {
      flags.push({
        severity: 'caution',
        code: 'returns-exceed-fcf',
        message: `Dividends and buybacks (${bn(returned)}) exceeded free cash flow (${bn(fcf)}) in ${last.label}; the difference was funded from cash or borrowing.`,
      });
    }
    const netBorrowing = (last.debtIssued?.value ?? 0) - (last.debtRepaid?.value ?? 0);
    if (netBorrowing > 0.2 * Math.abs(last.ocf.value) && netBorrowing > 0) {
      flags.push({ severity: 'caution', code: 'net-borrowing', message: `Net new borrowing of ${bn(netBorrowing)} in ${last.label}, ${pct(netBorrowing / Math.abs(last.ocf.value))} of operating cash flow.` });
    }
    if (fcf < 0) flags.push({ severity: 'material', code: 'negative-fcf', message: `Free cash flow was negative in ${last.label} (${bn(fcf)}).` });
  }
  if (last?.netIncome && last.netIncome.value < 0) {
    flags.push({ severity: 'material', code: 'loss-making', message: `The company reported a net loss of ${bn(-last.netIncome.value)} in ${last.label}. Earnings-multiple and perpetuity valuations are unreliable until profitability is established.` });
  }
  for (const m of fin.balance.misaligned) {
    flags.push({ severity: 'info', code: `bs-misaligned-${m.item}`, message: `${m.item} is reported only at ${m.end}, not at the balance-sheet date ${fin.balance.asOf}; it is excluded rather than mixed in from another date.` });
  }
  for (const n of fin.narrowTagsUsed) {
    flags.push({ severity: 'info', code: `narrow-${n.item}`, message: `${n.item} is read from the tag ${n.tag}. ${n.note}` });
  }
  return flags;
}
