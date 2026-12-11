import 'server-only';

// Company page: market data, figures from filings, and what we know about the company
// (holdings, assessment, notes), for any ticker on the Desk or typed into search.

import { analyse, defaultAssumptions } from '../calc/analysis';
import type { Dataset } from '../dataset';
import { cachedAbout, type AboutResult } from './ai';
import { getPortfolio, listAssessments, normTicker, openAssessmentFor } from './assessments';
import { bookDashboard, holdingMeta, listEntries } from './books';
import { buildDataset, TickerNotFound } from './build';
import { listWatchlists } from './companies';
import { cacheGet, cacheSet, q } from './db';
import { getAnalyst, getFx, getHeadlines, getListingQuote, getNasdaqSummary, getSeries, yahooSymbol, type AnalystView, type Headline, type NasdaqSummary } from './market';
import { listingQuoteUsd } from './annual-report/dataset';
import { companyFacts, submissions, filingUrl } from './sec';
import { chartFromAnnualReport, chartFromFacts } from './statement-chart';
import type { StatementChartData } from '../statement-chart';
import { buildInsight, type Insight } from '../calc/insight';
import { fundamentals } from './universe';
import { tvQuote } from './tradingview';
import { globalData } from './global-data';
import { getPlan } from './plans';
import type { ResultsPlan } from '../plans';

export interface StatLine {
  label: string;
  value: string;
  note?: string;
}

export interface FinRow {
  label: string;
  end: string;
  values: Record<string, number | null>;
}

export interface CompanyProfile {
  ticker: string;
  name: string;
  /** Where the figures come from. */
  basis: 'sec' | 'annual-report' | 'market-only';
  tagline: string;
  quote: { price: number | null; change: number | null; changePct: number | null; asOf: string | null; source: string; currency: string; note: string | null };
  history: { date: string; close: number }[];
  historyCurrency: string;
  summary: NasdaqSummary | null;
  facts: { label: string; value: string }[];
  about: AboutResult | null;
  /** Shown when there is no checked About yet. */
  description: string | null;
  canWriteAbout: boolean;
  stats: StatLine[];
  statsNote: string | null;
  annual: FinRow[];
  quarters: FinRow[];
  ttm: FinRow | null;
  balance: { asOf: string | null; lines: { label: string; value: number | null }[] } | null;
  financialsSource: string | null;
  analyst: AnalystView | null;
  filings: { date: string; form: string; label: string; url: string }[];
  news: Headline[];
  position: Position;
  yahooUrl: string;
  secUrl: string | null;
  datasetError: string | null;
  /** Another listing of the same company that has figures (e.g. the London listing of an OTC ADR). */
  related: { ticker: string; label: string } | null;
  /** Headline lines from each statement by year and quarter, for the statements chart. */
  statementChart: StatementChartData | null;
  /** Spidergram checks and the fair value bar; null without filing figures. */
  insight: Insight | null;
  /** Shareholders, insiders and leadership come from US sources, so only US listings get them. */
  usListed: boolean;
  /** What we look for when it reports, and what we'll do. */
  plan: ResultsPlan | null;
}

export interface Position {
  held: { bucket: string; qty: number; cost: number; value: number | null; gainPct: number | null; weight: number | null; target: number; why: string; watch: string; trigger: string; currency: string } | null;
  plan: { value: number; sleeve: string; currency: string } | null;
  assessment: { id: string; status: string } | null;
  note: string;
  watchlists: string[];
  /** Every watchlist, and whether this company is on it. */
  lists: { id: string; name: string; has: boolean }[];
  inCompanies: boolean;
  nextResults: { date: string; confirmed: boolean; time: string | null } | null;
}

const FIELDS_ANNUAL: [string, string][] = [
  ['revenue', 'Revenue'],
  ['grossProfit', 'Gross profit'],
  ['operatingIncome', 'Operating profit'],
  ['pretaxIncome', 'Profit before tax'],
  ['incomeTax', 'Tax'],
  ['netIncome', 'Net profit'],
  ['epsDiluted', 'Diluted EPS'],
  ['dilutedShares', 'Diluted shares'],
  ['ocf', 'Operating cash flow'],
  ['capex', 'Capital expenditure'],
  ['fcf', 'Free cash flow'],
  ['sbc', 'Share-based pay'],
  ['dAndA', 'Depreciation and amortisation'],
  ['dividendsPaid', 'Dividends paid'],
  ['buybacks', 'Share buybacks'],
  ['acquisitions', 'Acquisitions'],
];

const v = (f: { value: number } | null | undefined) => (f ? f.value : null);

const ITEM_LABEL: Record<string, string> = {
  '1.01': 'material agreement', '1.02': 'agreement ended', '2.01': 'acquisition or disposal', '2.02': 'results', '2.03': 'new borrowing',
  '2.05': 'restructuring costs', '2.06': 'impairment', '3.02': 'share issue', '3.03': 'change to shareholder rights', '4.01': 'change of auditor',
  '4.02': 'restatement', '5.02': 'board or management change', '5.03': 'change to articles', '5.07': 'shareholder vote results',
  '7.01': 'investor communication', '8.01': 'other events',
};
const FORM_LABEL: Record<string, string> = {
  '10-K': 'Annual report', '10-Q': 'Quarterly report', '20-F': 'Annual report (foreign issuer)', '40-F': 'Annual report (Canadian issuer)',
  '6-K': 'Company report (foreign issuer)', 'DEF 14A': 'Proxy statement (AGM, pay, board)', 'S-1': 'Share offering', 'S-3': 'Share or debt offering',
};

export function describeFiling(form: string, items: string | undefined, reportDate: string | undefined): string {
  if (form === '8-K' || form === '8-K/A') {
    const words = (items ?? '').split(',').map((i) => ITEM_LABEL[i.trim()]).filter(Boolean);
    if (words.includes('results')) return `Results announcement${words.length > 1 ? `; ${words.filter((w) => w !== 'results').join('; ')}` : ''}`;
    return words.length ? `Company announcement: ${words.join('; ')}` : 'Company announcement';
  }
  const base = FORM_LABEL[form.replace('/A', '')] ?? form;
  const period = reportDate ? `, ${form.startsWith('10-Q') ? 'quarter' : 'year'} to ${new Date(`${reportDate}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : '';
  return `${base}${form.endsWith('/A') ? ' (amended)' : ''}${/^(10-K|10-Q|20-F|40-F)/.test(form) ? period : ''}`;
}

const pct = (n: number | null | undefined, d = 1) => (n === null || n === undefined || !Number.isFinite(n) ? '-' : `${(n * 100).toFixed(d)}%`);
const big = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  const a = Math.abs(n);
  const s = a >= 1e12 ? `${(a / 1e12).toFixed(2)}tn` : a >= 1e9 ? `${(a / 1e9).toFixed(1)}bn` : a >= 1e6 ? `${(a / 1e6).toFixed(0)}m` : a.toLocaleString('en-US');
  return `${n < 0 ? '−' : ''}$${s}`;
};
const usd = (n: number | null | undefined) => (n === null || n === undefined ? '-' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

async function statementChart(ds: Dataset | null): Promise<StatementChartData | null> {
  if (!ds) return null;
  if (ds.origin) return chartFromAnnualReport(ds.origin.extraction);
  const key = `stmtchart:v1:${ds.identity.cik}`;
  const hit = await cacheGet<StatementChartData>(key, 6 * 3_600_000).catch(() => null);
  if (hit?.fresh) return hit.value;
  try {
    const facts = await companyFacts(ds.identity.cik);
    if (!facts) return hit?.value ?? null;
    const chart = chartFromFacts(facts);
    if (!chart.annual.length) return null;
    await cacheSet(key, chart).catch(() => {});
    return chart;
  } catch {
    return hit?.value ?? null;
  }
}

async function uploadedDataset(ticker: string): Promise<Dataset | null> {
  const id = await openAssessmentFor(ticker);
  if (!id) return null;
  const rows = await q<{ draft: { dataset: Dataset } }>('SELECT draft FROM assessments WHERE id = $1', [id]);
  const ds = rows[0]?.draft.dataset;
  return ds?.origin ? ds : null;
}

export async function companyProfile(tickerIn: string): Promise<CompanyProfile> {
  const ticker = normTicker(tickerIn);
  const inBook = (await listEntries().catch(() => [])).some((e) => e.ticker === ticker);
  const holding = inBook ? (await holdingMeta([ticker]))[ticker] : undefined;

  // Figures: SEC filings, else an uploaded annual report, else market data only.
  let ds: Dataset | null = await uploadedDataset(ticker);
  let datasetError: string | null = null;
  if (!ds) {
    try {
      ds = await buildDataset(ticker);
    } catch (e) {
      datasetError = e instanceof TickerNotFound ? 'This company does not file with the SEC, so there are no filing figures.' : (e as Error).message;
    }
  }
  if (ds && !ds.origin && !ds.route.supported && !ds.annual.length) {
    datasetError = 'This company publishes no financial figures with the SEC (its US shares trade over the counter).';
    ds = null;
  }
  const basis: CompanyProfile['basis'] = ds?.origin ? 'annual-report' : ds ? 'sec' : 'market-only';
  const isUs = basis !== 'annual-report' && !/-[A-Z]{2}$/.test(ticker);

  // Price history: five years where the source has it.
  const from = new Date(Date.now() - 5 * 365.25 * 86_400_000).toISOString().slice(0, 10);
  const listing = ds?.origin?.listing;
  const seriesP = getSeries(
    listing
      ? { ticker: listing.symbol, cnbc: listing.symbol, yahoo: '', nasdaq: null }
      : { ticker, yahoo: holding?.yahoo, nasdaq: holding?.nasdaq === undefined ? 'stocks' : holding.nasdaq },
    from,
  ).catch(() => null);
  const chartP = statementChart(ds);
  const bookP = holding ? bookDashboard().catch(() => null) : Promise.resolve(null);
  const globalP = globalData(listing?.symbol ?? ticker).catch(() => null);
  const [summary, nasdaqAnalyst, news, subs, portfolio, assessments, watchlists, added] = await Promise.all([
    isUs ? getNasdaqSummary(ticker) : Promise.resolve(null),
    isUs ? getAnalyst(ticker).catch(() => null) : Promise.resolve(null),
    isUs ? getHeadlines(ticker) : Promise.resolve([]),
    basis === 'sec' && ds ? submissions(ds.identity.cik).catch(() => null) : Promise.resolve(null),
    getPortfolio(),
    listAssessments(),
    listWatchlists(),
    q<{ note: string; earnings_override: string | Date | null }>('SELECT note, earnings_override FROM companies WHERE ticker = $1', [ticker]),
  ]);

  const series = await seriesP;
  // Anything our US sources don't have (analysts for a Hong Kong listing, say) comes from TradingView.
  const g = await globalP;
  let analyst: AnalystView | null = nasdaqAnalyst && (nasdaqAnalyst.consensus || nasdaqAnalyst.target) ? nasdaqAnalyst : null;
  if (!analyst && g?.analyst) {
    analyst = {
      ticker,
      earningsDate: g.nextEarnings,
      earningsConfirmed: false,
      earningsTime: null,
      consensus: g.analyst.consensus,
      buy: g.analyst.buy,
      hold: g.analyst.hold,
      sell: g.analyst.sell,
      target: g.analyst.target,
      targetLow: g.analyst.targetLow,
      targetHigh: g.analyst.targetHigh,
      fetchedAt: new Date().toISOString(),
      source: 'TradingView',
      upside: g.analyst.upside,
    };
  } else if (analyst && !analyst.earningsDate && g?.nextEarnings) analyst = { ...analyst, earningsDate: g.nextEarnings };
  if (!analyst && nasdaqAnalyst?.earningsDate) analyst = nasdaqAnalyst;

  // Quote. For an uploaded company, show the home-market price in its own currency.
  let quote: CompanyProfile['quote'];
  let history = series?.points ?? [];
  let historyCurrency = 'USD';
  let listingName: string | null = null;
  if (listing) {
    const q2 = await listingQuoteUsd(listing);
    const localCcy = ds!.origin!.extraction.currency;
    const last = series?.last ?? null;
    // CNBC charts London prices in pence: rescale to match the quote if needed.
    const local = q2.providerNote.match(/at ([A-Z]{3}) ([\d.]+)/);
    const localPrice = local ? Number(local[2]) : null;
    const scale = last && localPrice && Math.abs(last / localPrice - 100) < 5 ? 0.01 : 1;
    history = history.map((p) => ({ date: p.date, close: p.close * scale }));
    historyCurrency = local?.[1] ?? localCcy;
    const prev = series?.prevClose ? series.prevClose * scale : null;
    quote = {
      price: localPrice ?? (last ? last * scale : null),
      change: localPrice && prev ? localPrice - prev : null,
      changePct: localPrice && prev ? localPrice / prev - 1 : null,
      asOf: q2.asOf,
      source: 'CNBC',
      currency: historyCurrency,
      note: q2.price ? `≈ ${usd(q2.price)} at today's rate` : null,
    };
  } else if (basis === 'market-only' && !isUs && !holding) {
    // A home-market listing we have no figures for (FirstRand on the JSE): local price and currency.
    const lq = await getListingQuote(ticker).catch(() => null);
    const last = series?.last ?? null;
    // Yahoo charts Johannesburg and London in cents and pence: rescale to the quote's major unit.
    const scale = lq && last && Math.abs(last / lq.price - 100) < 5 ? 0.01 : 1;
    history = history.map((p) => ({ date: p.date, close: p.close * scale }));
    historyCurrency = lq?.currency ?? 'USD';
    listingName = lq?.name ?? null;
    const price = lq?.price ?? (last ? last * scale : null);
    const prev = series?.prevClose ? series.prevClose * scale : null;
    const fx = lq && lq.currency !== 'USD' ? await getFx(lq.currency).catch(() => null) : null;
    quote = {
      price,
      change: price && prev ? price - prev : null,
      changePct: price && prev ? price / prev - 1 : null,
      asOf: series?.lastAt ?? null,
      source: series?.source ?? '',
      currency: historyCurrency,
      note: price && fx?.perUsd ? `≈ ${usd(price / fx.perUsd)} at today's rate` : null,
    };
  } else {
    const price = series?.last ?? ds?.price.price ?? null;
    const prev = series?.prevClose ?? null;
    quote = {
      price,
      change: price && prev ? price - prev : null,
      changePct: price && prev ? price / prev - 1 : null,
      asOf: series?.lastAt ?? ds?.price.asOf ?? null,
      source: series?.source ?? ds?.price.provider ?? '',
      currency: holding?.currency && holding.currency !== 'GBX' ? holding.currency : 'USD',
      note: null,
    };
  }

  // Figures from filings.
  const an = ds && ds.route.supported ? analyse(ds, defaultAssumptions(ds)) : null;
  let insight: Insight | null = null;
  if (ds && an) {
    // Without a share count in the figures, market value ÷ price gives one (home listings via TradingView).
    let sharesHint: { value: number; from: string } | null = null;
    if (!ds.shares.latestDiluted && !ds.shares.coverPage && an.price.ok && an.price.value.value > 0) {
      const tv = await tvQuote(ds.origin?.listing.symbol ?? ticker).catch(() => null);
      if (tv?.marketCapUsd) sharesHint = { value: tv.marketCapUsd / an.price.value.value, from: 'market value ÷ price, TradingView' };
    }
    const f = isUs ? ((await fundamentals([{ ticker, fund: false }]).catch(() => ({}))) as Record<string, { pe: number | null; fwdPe: number | null }>)[ticker] : undefined;
    const peOwn = an.multiples.find((m) => m.label === 'Price / reported EPS')?.value;
    insight = buildInsight({
      ds,
      an,
      pe: f?.pe ?? (peOwn?.ok ? peOwn.value : null) ?? g?.peTtm ?? null,
      fwdPe: f?.fwdPe ?? null,
      consensus: analyst?.consensus ?? null,
      target: analyst?.target ?? null,
      yieldPct: summary?.yieldPct ?? g?.dividendYieldPct ?? null,
      sharesHint,
      beta: g?.beta ?? null,
      revenueGrowthNext: g?.revenueGrowthNext ?? null,
    });
  }
  const toRow = (r: Dataset['annual'][number]): FinRow => {
    const values: Record<string, number | null> = {};
    for (const [k] of FIELDS_ANNUAL) values[k] = k === 'fcf' ? (r.ocf && r.capex ? r.ocf.value - r.capex.value : null) : v((r as unknown as Record<string, { value: number } | null>)[k]);
    return { label: r.label, end: r.end, values };
  };
  const annual = (ds?.annual ?? []).map(toRow);
  const quarters = (ds?.quarters ?? []).slice(-8).map((r) => ({
    label: r.label,
    end: r.end,
    values: { revenue: v(r.revenue), netIncome: v(r.netIncome), ocf: v(r.ocf), capex: v(r.capex), fcf: r.ocf && r.capex ? r.ocf.value - r.capex.value : null },
  }));
  const ttm = ds && ds.ttm.revenue.value !== null && ds.ttm.revenue.method === 'annual-plus-ytd'
    ? {
        label: 'TTM',
        end: ds.ttm.revenue.through ?? '',
        values: {
          revenue: ds.ttm.revenue.value, netIncome: ds.ttm.netIncome.value, ocf: ds.ttm.ocf.value, capex: ds.ttm.capex.value,
          fcf: ds.ttm.ocf.value !== null && ds.ttm.capex.value !== null ? ds.ttm.ocf.value - ds.ttm.capex.value : null,
          epsDiluted: an?.earnings.reportedEps.ok ? an.earnings.reportedEps.value.value : null,
          sbc: ds.ttm.sbc.value, dAndA: ds.ttm.dAndA.value,
        },
      }
    : null;
  const b = ds?.balance;
  const balance = b
    ? {
        asOf: b.asOf,
        lines: [
          { label: 'Cash and equivalents', value: v(b.cash) },
          { label: 'Short-term investments', value: v(b.shortTermInvestments) },
          { label: 'Long-term investments', value: v(b.longTermInvestments) },
          { label: 'Debt due within a year', value: v(b.shortTermDebt) },
          { label: 'Long-term debt', value: v(b.longTermDebt) },
          { label: 'Lease liabilities', value: (v(b.operatingLeaseLiabilities) ?? 0) + (v(b.financeLeaseLiabilities) ?? 0) || null },
          { label: 'Goodwill', value: v(b.goodwill) },
          { label: "Shareholders' equity", value: v(b.equity) },
          { label: 'Total assets', value: v(b.totalAssets) },
        ],
      }
    : null;

  // Key statistics. Valuation uses the US-dollar price the analysis is built on.
  const stats: StatLine[] = [];
  let statsNote: string | null = null;
  if (ds && an) {
    const last = ds.annual.at(-1);
    const prevYr = ds.annual.at(-2);
    const shares = ds.shares.latestDiluted?.value ?? ds.shares.coverPage?.value ?? null;
    const usdPrice = an.price.ok ? an.price.value.value : null;
    const mcap = summary?.marketCap ?? (usdPrice && shares ? usdPrice * shares : null);
    const cashInv = (v(b?.cash) ?? 0) + (v(b?.shortTermInvestments) ?? 0);
    const debt = (v(b?.shortTermDebt) ?? 0) + (v(b?.longTermDebt) ?? 0);
    const m = Object.fromEntries(an.multiples.map((x) => [x.label, x.value.ok ? x.value.value : null]));
    stats.push(
      { label: 'Market value', value: big(mcap) },
      { label: 'P/E (trailing)', value: m['Price / reported EPS'] ? `${m['Price / reported EPS'].toFixed(1)}×` : '-' },
      { label: `Revenue growth (${last?.label ?? ''})`, value: last?.revenue && prevYr?.revenue ? pct(last.revenue.value / prevYr.revenue.value - 1) : '-' },
      { label: 'Cash and investments', value: big(cashInv || null) },
      { label: 'Enterprise value / revenue', value: m['Market EV / revenue'] ? `${m['Market EV / revenue'].toFixed(1)}×` : '-' },
      { label: 'EPS (trailing)', value: an.earnings.reportedEps.ok ? usd(an.earnings.reportedEps.value.value) : '-' },
      { label: `Operating margin (${last?.label ?? ''})`, value: last?.operatingIncome && last?.revenue ? pct(last.operatingIncome.value / last.revenue.value) : '-' },
      { label: 'Debt', value: big(debt || null) },
      { label: 'Free cash flow yield', value: m['FCF yield on market cap'] !== undefined && m['FCF yield on market cap'] !== null ? pct(m['FCF yield on market cap']) : '-' },
      { label: 'Dividend / yield', value: summary?.dividend ? `$${summary.dividend.toFixed(2)} / ${summary.yieldPct?.toFixed(2) ?? '-'}%` : last?.dividendsPerShare ? `${usd(last.dividendsPerShare.value)} (${last.label})` : 'none' },
      { label: `Net margin (${last?.label ?? ''})`, value: last?.netIncome && last?.revenue ? pct(last.netIncome.value / last.revenue.value) : '-' },
      { label: debt <= cashInv ? 'Net cash' : 'Net debt', value: big(Math.abs(cashInv - debt) || null) },
      { label: '52-week range', value: summary?.low52 && summary?.high52 ? `${usd(summary.low52)} to ${usd(summary.high52)}` : rangeOf(history) },
      { label: 'Ex-dividend date', value: summary?.exDividend ? fmtDate(summary.exDividend) : '-' },
      { label: 'Capex / operating cash flow (TTM)', value: ds.ttm.capex.value !== null && ds.ttm.ocf.value ? pct(ds.ttm.capex.value / ds.ttm.ocf.value, 0) : '-' },
      { label: 'Shares (diluted)', value: shares ? `${(shares / 1e9).toFixed(shares >= 1e9 ? 2 : 3)}bn` : '-' },
    );
    if (an.financial) {
      const f = an.financial;
      const y = f.years.at(-1);
      const pb = f.kind === 'bank' ? f.priceToTangibleBook : f.priceToBook;
      stats.splice(4, 0, { label: f.kind === 'bank' ? 'Price / tangible book' : 'Price / book', value: pb.ok ? `${pb.value.toFixed(2)}×` : '-' });
      stats.splice(5, 0, { label: f.kind === 'bank' ? 'Return on tangible equity' : 'Return on equity', value: pct(f.kind === 'bank' ? y?.rote : y?.roe) });
    }
    const notes: string[] = [];
    if (an.earnings.reportedEps.ok && last?.netIncome && last.operatingIncome && last.netIncome.value > last.operatingIncome.value)
      notes.push('Net profit is above operating profit, usually because of gains on investments, so the P/E flatters the business.');
    if (ds.reportingCurrency && ds.reportingCurrency !== 'USD') notes.push(`Figures converted from ${ds.reportingCurrency} to US dollars at one current rate.`);
    statsNote = [...notes, basis === 'sec' ? `Calculated from SEC filings${b?.asOf ? ` to ${fmtDate(b.asOf)}` : ''}.` : 'Calculated from the uploaded annual report.'].join(' ');
  }

  // Facts beside the About paragraph.
  const about = ds && basis === 'sec' ? await cachedAbout(ds) : null;
  const addr = subs?.addresses?.business;
  const ye = ds?.identity.fiscalYearEnd;
  const facts: { label: string; value: string }[] = [];
  const sector = summary?.sector ?? g?.sector ?? null;
  if (sector) facts.push({ label: 'Sector', value: sector });
  const industry = about?.industry ?? summary?.industry ?? g?.industry ?? ds?.identity.sicDescription ?? null;
  if (industry) facts.push({ label: 'Industry', value: industry });
  if (about?.segments.length) facts.push({ label: 'Segments', value: about.segments.join(' · ') });
  if (addr?.city) {
    // US states are two-letter codes (CA); other countries come as descriptions.
    const desc = addr.stateOrCountryDescription;
    const where = desc ? (/^[A-Z]{2}$/.test(desc) ? desc : titleCase(desc)) : addr.stateOrCountry;
    facts.push({ label: 'Headquarters', value: `${titleCase(addr.city)}${where ? `, ${where}` : ''}` });
  }
  if (ye && /^\d{4}$/.test(ye)) facts.push({ label: 'Year end', value: new Date(Date.UTC(2001, Number(ye.slice(0, 2)) - 1, Number(ye.slice(2)))).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }) });
  if (listing) facts.push({ label: 'Listed', value: listing.exchange });
  else if (ds?.identity.exchange) facts.push({ label: 'Listed', value: ds.identity.exchange });

  // Filings.
  const filings: CompanyProfile['filings'] = [];
  if (subs && ds) {
    const r = subs.filings.recent;
    for (let i = 0; i < r.form.length && filings.length < 8; i++) {
      if (!/^(10-K|10-Q|8-K|20-F|40-F|6-K|DEF 14A)(\/A)?$/.test(r.form[i])) continue;
      filings.push({ date: r.filingDate[i], form: r.form[i], label: describeFiling(r.form[i], r.items?.[i], r.reportDate[i]), url: filingUrl(ds.identity.cik, r.accessionNumber[i], r.primaryDocument[i]) });
    }
  }

  // Our position.
  let held: Position['held'] = null;
  if (holding) {
    const d = await bookP;
    const h = d?.holdings.find((x) => x.ticker === ticker);
    if (h && h.qty > 0)
      held = { bucket: h.bucket === 'core' ? 'Core' : 'Opportunistic', qty: h.qty, cost: h.cost, value: h.value, gainPct: h.gainPct, weight: h.weight, target: h.target, why: h.why, watch: h.watch, trigger: h.trigger, currency: d!.currency };
  }
  const rh = portfolio.holdings.filter((h) => h.ticker.toUpperCase() === ticker && h.value > 0);
  const plan = rh.length ? { value: rh.reduce((a, h) => a + h.value, 0), sleeve: rh[0].sleeve, currency: portfolio.baseCurrency } : null;
  const a = assessments.find((x) => normTicker(x.ticker) === ticker);
  const decision = a?.last_decision ?? a?.choice;
  const override = added[0]?.earnings_override ? new Date(added[0].earnings_override as string).toISOString().slice(0, 10) : null;
  const today = new Date().toISOString().slice(0, 10);
  const position: Position = {
    held,
    plan,
    assessment: a ? { id: a.id, status: decision ? `Decision: ${decision[0].toUpperCase()}${decision.slice(1)}` : 'In progress' } : null,
    note: added[0]?.note ?? '',
    watchlists: watchlists.filter((w) => w.tickers.includes(ticker)).map((w) => w.name),
    lists: watchlists.map((w) => ({ id: w.id, name: w.name, has: w.tickers.includes(ticker) })),
    inCompanies: !!(holding || a || added[0] || watchlists.some((w) => w.tickers.includes(ticker))),
    nextResults: override && override >= today
      ? { date: override, confirmed: true, time: null }
      : analyst?.earningsDate && analyst.earningsDate >= today
        ? { date: analyst.earningsDate, confirmed: analyst.earningsConfirmed, time: analyst.earningsTime }
        : null,
  };

  const listed = await q<{ name: string }>('SELECT name FROM companies WHERE ticker = $1', [ticker]).catch(() => []);
  // Our own names read best ("BAE Systems", not "BAE SYSTEMS PLC /FI/").
  const name = (holding && holding.name !== ticker ? holding.name : null) ?? listed[0]?.name ?? summary?.name ?? (ds ? tidyName(ds.identity.name) : null) ?? a?.company ?? (listingName ? tidyName(listingName) : null) ?? ticker;
  const what = holding?.what ?? '';
  const tagline = [what, about?.industry && !what ? about.industry : null, summary?.sector && !what && !about ? summary.sector : null].filter(Boolean).join(' · ');

  return {
    ticker,
    name,
    basis,
    tagline,
    quote,
    history,
    historyCurrency,
    summary,
    facts,
    about,
    description: about ? null : summary?.description ?? null,
    canWriteAbout: !about && basis === 'sec' && !!ds?.latestAnnualFiling && /^(10-K|20-F|40-F)/.test(ds.latestAnnualFiling.form),
    stats,
    statsNote,
    annual,
    quarters,
    ttm,
    balance,
    financialsSource: basis === 'sec' ? 'SEC filings (10-K, 10-Q, 20-F)' : basis === 'annual-report' ? 'the uploaded annual report' : null,
    analyst: analyst && (analyst.consensus || analyst.target) ? analyst : null,
    filings,
    news,
    position,
    yahooUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(yahooSymbol(listing?.symbol ?? ticker, holding?.yahoo))}`,
    secUrl: basis === 'sec' && ds ? ds.identity.edgarUrl : null,
    datasetError,
    related: basis === 'market-only' ? relatedListing(name, ticker, assessments) : null,
    statementChart: await chartP,
    insight,
    usListed: isUs && basis === 'sec',
    plan: await getPlan(ticker),
  };
}

function relatedListing(name: string, ticker: string, assessments: Awaited<ReturnType<typeof listAssessments>>): CompanyProfile['related'] {
  const word = name.split(/\s+/)[0]?.toLowerCase();
  if (!word || word.length < 3) return null;
  const hit = assessments.find((a) => normTicker(a.ticker) !== ticker && /-[A-Z]{2}$/.test(a.ticker) && a.company.toLowerCase().startsWith(word));
  return hit ? { ticker: hit.ticker, label: `${hit.company} (${hit.ticker})` } : null;
}

function rangeOf(h: { date: string; close: number }[]) {
  const cutoff = new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);
  const yr = h.filter((p) => p.date >= cutoff).map((p) => p.close);
  return yr.length ? `${Math.min(...yr).toFixed(2)} to ${Math.max(...yr).toFixed(2)}` : '-';
}
function fmtDate(iso: string) {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function titleCase(s: string) {
  return s.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase());
}
/** SEC names: drop state suffixes ("/DE/", "/FI/") and soften all-capitals. */
function tidyName(n: string) {
  const s = n.replace(/\s*\/[A-Z]{2,3}\/?\s*$/, '').trim();
  return s === s.toUpperCase() ? titleCase(s).replace(/\b(Plc|Nv|Sa|Ag|Se|Ltd|Inc|Co)\b/g, (w) => (['Plc', 'Nv', 'Sa', 'Ag', 'Se'].includes(w) ? w.toUpperCase() : w)) : s;
}
