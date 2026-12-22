import 'server-only';

// TradingView's public symbol search and screener: free, keyless and global (Johannesburg,
// Lima, São Paulo, Mumbai...). Used to find a company's home (primary) listing and to price
// listings our other sources don't cover. Unofficial, like the CNBC and Yahoo feeds.

import { canonTicker } from '../ticker';
import { fetchWithRetry } from './http';
import type { SymbolMatch } from './symbols';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const H = { 'User-Agent': UA, Origin: 'https://www.tradingview.com', Referer: 'https://www.tradingview.com/' };

/** TradingView exchange -> the Desk's country suffix, and the exchange's display name. */
const EXCHANGES: Record<string, [string, string]> = {
  JSE: ['ZA', 'Johannesburg Stock Exchange'], BVL: ['PE', 'Lima Stock Exchange'], BCS: ['CL', 'Santiago Stock Exchange'], BMFBOVESPA: ['BR', 'B3 (São Paulo)'],
  BMV: ['MX', 'Mexican Stock Exchange'], BCBA: ['AR', 'Buenos Aires Stock Exchange'], BYMA: ['AR', 'Buenos Aires Stock Exchange'], BVC: ['CO', 'Colombia Stock Exchange'],
  NSE: ['IN', 'National Stock Exchange of India'], BSE: ['IN', 'Bombay Stock Exchange'], KRX: ['KR', 'Korea Exchange'], TWSE: ['TW', 'Taiwan Stock Exchange'],
  SGX: ['SG', 'Singapore Exchange'], NZX: ['NZ', 'NZX'], TASE: ['IL', 'Tel Aviv Stock Exchange'], GPW: ['PL', 'Warsaw Stock Exchange'], BIST: ['TR', 'Borsa Istanbul'],
  TADAWUL: ['SA', 'Saudi Exchange'], ADX: ['AE', 'Abu Dhabi Securities Exchange'], DFM: ['AE', 'Dubai Financial Market'], EGX: ['EG', 'Egyptian Exchange'],
  NSENG: ['NG', 'Nigerian Exchange'], NSEKE: ['KE', 'Nairobi Securities Exchange'], IDX: ['ID', 'Indonesia Stock Exchange'], SET: ['TH', 'Stock Exchange of Thailand'],
  MYX: ['MY', 'Bursa Malaysia'], PSE: ['PH', 'Philippine Stock Exchange'], SSE: ['CN', 'Shanghai Stock Exchange'], SZSE: ['CN', 'Shenzhen Stock Exchange'],
  XETR: ['DE', 'XETRA'], LSE: ['GB', 'London Stock Exchange'], SIX: ['CH', 'SIX Swiss Exchange'], BME: ['ES', 'Madrid'], MIL: ['IT', 'Borsa Italiana'],
  OMXSTO: ['SE', 'Nasdaq Stockholm'], OMXCOP: ['DK', 'Nasdaq Copenhagen'], OMXHEX: ['FI', 'Nasdaq Helsinki'], OSL: ['NO', 'Oslo Børs'], ASX: ['AU', 'ASX'],
  TSE: ['JP', 'Tokyo Stock Exchange'], HKEX: ['HK', 'Hong Kong Stock Exchange'], TSX: ['CA', 'Toronto Stock Exchange'], VIE: ['AT', 'Vienna Stock Exchange'],
  EURONEXT: ['NL', 'Euronext'],
};
/** Country suffix -> the exchange to price it on. */
const HOME: Record<string, string> = Object.fromEntries(
  Object.entries(EXCHANGES)
    .filter(([ex]) => !['BSE', 'BYMA', 'SZSE', 'DFM'].includes(ex))
    .map(([ex, [cc]]) => [cc, ex]),
);
Object.assign(HOME, { FR: 'EURONEXT', BE: 'EURONEXT', PT: 'EURONEXT', IE: 'EURONEXT' });

interface TvSymbol {
  symbol: string;
  description: string;
  type: string;
  exchange: string;
  country?: string;
  currency_code?: string;
  is_primary_listing?: boolean;
}

/** Home listings matching a name or ticker, as Desk tickers (FSR-ZA). US listings are left to Nasdaq and CNBC. */
export async function tvSearch(query: string): Promise<SymbolMatch[]> {
  const res = await fetchWithRetry(
    `https://symbol-search.tradingview.com/symbol_search/v3/?text=${encodeURIComponent(query)}&hl=0&lang=en&search_type=stocks&domain=production`,
    { provider: 'TradingView', headers: H, retries: 1, timeoutMs: 8000 },
  );
  const j = (await res.json().catch(() => null)) as { symbols?: TvSymbol[] } | null;
  return tvHomeListings(j?.symbols ?? []);
}

export function tvHomeListings(symbols: TvSymbol[]): SymbolMatch[] {
  const out: SymbolMatch[] = [];
  for (const s of symbols) {
    const ex = EXCHANGES[s.exchange];
    if (!ex || !s.is_primary_listing || !/^(stock|fund)$/.test(s.type)) continue;
    const cc = s.exchange === 'EURONEXT' ? (s.country && /^[A-Z]{2}$/.test(s.country) ? s.country : 'NL') : ex[0];
    out.push({ ticker: canonTicker(`${s.symbol.replace(/[^A-Z0-9&]/gi, '')}-${cc}`), name: s.description.replace(/<\/?em>/g, ''), exchange: ex[1] });
  }
  return out;
}

export interface TvQuote {
  price: number; // major units (rand, not cents)
  prevClose: number | null;
  currency: string;
  name: string | null;
  exchange: string | null;
  marketCapUsd: number | null;
}

const MINOR: Record<string, string> = { ZAC: 'ZAR', GBX: 'GBP', ILA: 'ILS' };

/** Latest price of a Desk ticker (FSR-ZA, ALICORC1-PE) on its home exchange. Null if TradingView doesn't have it. */
export async function tvQuote(ticker: string): Promise<TvQuote | null> {
  const m = ticker.match(/^(.+?)\.?-([A-Z]{2})$/);
  if (!m || !HOME[m[2]]) return null;
  // Hong Kong tickers have no leading zeros there (HKEX:700).
  const sym = `${HOME[m[2]]}:${m[2] === 'HK' ? m[1].replace(/^0+(?=\d)/, '') : m[1]}`;
  const res = await fetchWithRetry('https://scanner.tradingview.com/global/scan', {
    provider: 'TradingView',
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols: { tickers: [sym], query: { types: [] } }, columns: ['close', 'change', 'currency', 'description', 'exchange', 'market_cap_basic'] }),
    retries: 1,
    timeoutMs: 8000,
  }).catch(() => null);
  const row = (await res?.json().catch(() => null))?.data?.[0]?.d as [number, number, string, string, string, number] | undefined;
  if (!row || typeof row[0] !== 'number') return null;
  const [close, change, ccy, name, exchange, mcap] = row;
  const minor = MINOR[ccy?.toUpperCase()];
  const price = minor ? close / 100 : close;
  return {
    price,
    prevClose: typeof change === 'number' ? price / (1 + change / 100) : null,
    currency: minor ?? ccy?.toUpperCase() ?? 'USD',
    name: name ?? null,
    exchange: EXCHANGES[exchange]?.[1] ?? exchange ?? null,
    marketCapUsd: typeof mcap === 'number' ? mcap : null,
  };
}

// ------------------------------------------------------------------ fundamentals

export interface TvFundamentals {
  symbol: string;
  name: string | null;
  sector: string | null;
  industry: string | null;
  country: string | null;
  marketCapUsd: number | null;
  peTtm: number | null;
  /** Share-price sensitivity to the market over the last year (1 = moves with it). */
  beta: number | null;
  dividendYieldPct: number | null;
  /** Analysts' expected revenue growth for the next financial year, from consensus revenue. */
  revenueGrowthNext: number | null;
  epsTtm: number | null;
  epsNextFy: number | null;
  nextEarnings: string | null; // YYYY-MM-DD
  /** Price moves as fractions (0.05 = +5%). */
  ytdPct: number | null;
  yearPct: number | null;
  week52: [number, number] | null; // low, high, trading currency
  employees: number | null;
  /** Latest annual revenue in US dollars. */
  revenueUsd: number | null;
  /** Revenue growth over the last twelve months vs the twelve before. */
  revenueGrowthTtm: number | null;
  grossMargin: number | null;
  netMargin: number | null;
  roe: number | null;
  debtToEquity: number | null;
  /** Currency the EPS figures are in. */
  epsCurrency: string | null;
  analyst: {
    consensus: string | null;
    buy: number;
    hold: number;
    sell: number;
    total: number;
    /** Price targets in US dollars (TradingView reports them in the company's reporting currency, converted here). */
    target: number | null;
    targetLow: number | null;
    targetHigh: number | null;
    /** Average target ÷ price − 1, both in the same currency. */
    upside: number | null;
  } | null;
}

const FCOLS = [
  'description', 'close', 'currency', 'fundamental_currency_code', 'sector', 'industry', 'country', 'market_cap_basic', 'price_earnings_ttm', 'beta_1_year',
  'dividends_yield', 'recommendation_mark', 'recommendation_buy', 'recommendation_over', 'recommendation_hold', 'recommendation_under', 'recommendation_sell',
  'recommendation_total', 'price_target_average', 'price_target_low', 'price_target_high', 'earnings_release_next_date', 'total_revenue', 'revenue_forecast_next_fy',
  'earnings_per_share_diluted_ttm', 'earnings_per_share_forecast_next_fy', 'Perf.YTD', 'Perf.Y', 'price_52_week_low', 'price_52_week_high', 'number_of_employees',
  'total_revenue_yoy_growth_ttm', 'gross_margin', 'net_margin', 'return_on_equity', 'debt_to_equity',
] as const;

/** The TradingView symbols a Desk ticker could be, best first. */
export function tvSymbols(ticker: string): string[] {
  const t = ticker.toUpperCase();
  const home = t.match(/^(.+?)-([A-Z]{2})$/);
  if (home && HOME[home[2]]) {
    let sym = home[1];
    if (home[2] === 'HK') sym = sym.replace(/^0+(?=\d)/, '');
    return [`${HOME[home[2]]}:${sym}`];
  }
  if (/-/.test(t)) return [];
  return ['NASDAQ', 'NYSE', 'AMEX', 'NYSE ARCA'].map((ex) => `${ex.replace(' ', '')}:${t}`);
}

/** Consensus wording from TradingView's 1 (strong buy) to 5 (strong sell) mark. */
export const consensusOf = (mark: number | null | undefined) =>
  typeof mark !== 'number' ? null : mark < 1.5 ? 'Strong Buy' : mark < 2.5 ? 'Buy' : mark < 3.5 ? 'Hold' : mark < 4.5 ? 'Sell' : 'Strong Sell';

/** Analyst consensus, sector, beta and more for any listing TradingView covers. Null if it has nothing. */
export async function tvFundamentals(ticker: string, usdPerUnit?: (ccy: string) => Promise<number | null>): Promise<TvFundamentals | null> {
  const tickers = tvSymbols(ticker);
  if (!tickers.length) return null;
  const res = await fetchWithRetry('https://scanner.tradingview.com/global/scan', {
    provider: 'TradingView',
    method: 'POST',
    headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbols: { tickers, query: { types: [] } }, columns: FCOLS }),
    retries: 1,
    timeoutMs: 8000,
  }).catch(() => null);
  const rows = ((await res?.json().catch(() => null))?.data ?? []) as { s: string; d: unknown[] }[];
  const row = tickers.map((t) => rows.find((r) => r.s === t)).find(Boolean);
  if (!row) return null;
  const v = Object.fromEntries(FCOLS.map((c, i) => [c, row.d[i]])) as Record<(typeof FCOLS)[number], unknown>;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const close = n(v.close);
  const ccy = String(v.currency ?? '').toUpperCase();
  const fccy = String(v.fundamental_currency_code ?? ccy).toUpperCase();
  const minor = MINOR[ccy];
  // Targets are in the reporting currency; the price is in the trading currency.
  let priceInF: number | null = null;
  if (close !== null) {
    const priceMajor = minor ? close / 100 : close;
    const tradeCcy = minor ?? ccy;
    if (tradeCcy === fccy) priceInF = priceMajor;
    else if (usdPerUnit) {
      const a = await usdPerUnit(tradeCcy);
      const b = await usdPerUnit(fccy);
      if (a && b) priceInF = (priceMajor * a) / b;
    }
  }
  const toUsd = fccy === 'USD' ? 1 : usdPerUnit ? await usdPerUnit(fccy) : null;
  const total = n(v.recommendation_total) ?? 0;
  const tgt = n(v.price_target_average);
  const rev = n(v.total_revenue);
  const revNext = n(v.revenue_forecast_next_fy);
  const date = n(v.earnings_release_next_date);
  return {
    symbol: row.s,
    name: (v.description as string) ?? null,
    sector: (v.sector as string) ?? null,
    industry: (v.industry as string) ?? null,
    country: (v.country as string) ?? null,
    marketCapUsd: n(v.market_cap_basic),
    peTtm: n(v.price_earnings_ttm),
    beta: n(v.beta_1_year),
    dividendYieldPct: n(v.dividends_yield),
    revenueGrowthNext: rev && revNext && rev > 0 ? revNext / rev - 1 : null,
    epsTtm: n(v.earnings_per_share_diluted_ttm),
    epsNextFy: n(v.earnings_per_share_forecast_next_fy),
    nextEarnings: date && date * 1000 > Date.now() - 86_400_000 ? new Date(date * 1000).toISOString().slice(0, 10) : null,
    ytdPct: n(v['Perf.YTD']) !== null ? n(v['Perf.YTD'])! / 100 : null,
    yearPct: n(v['Perf.Y']) !== null ? n(v['Perf.Y'])! / 100 : null,
    week52: n(v.price_52_week_low) !== null && n(v.price_52_week_high) !== null ? [n(v.price_52_week_low)!, n(v.price_52_week_high)!] : null,
    employees: n(v.number_of_employees),
    revenueUsd: rev !== null && toUsd ? rev * toUsd : null,
    revenueGrowthTtm: n(v.total_revenue_yoy_growth_ttm) !== null ? n(v.total_revenue_yoy_growth_ttm)! / 100 : null,
    grossMargin: n(v.gross_margin) !== null ? n(v.gross_margin)! / 100 : null,
    netMargin: n(v.net_margin) !== null ? n(v.net_margin)! / 100 : null,
    roe: n(v.return_on_equity) !== null ? n(v.return_on_equity)! / 100 : null,
    debtToEquity: n(v.debt_to_equity),
    epsCurrency: fccy || null,
    analyst: total
      ? {
          consensus: consensusOf(n(v.recommendation_mark)),
          buy: (n(v.recommendation_buy) ?? 0) + (n(v.recommendation_over) ?? 0),
          hold: n(v.recommendation_hold) ?? 0,
          sell: (n(v.recommendation_sell) ?? 0) + (n(v.recommendation_under) ?? 0),
          total,
          target: tgt !== null && toUsd ? tgt * toUsd : null,
          targetLow: n(v.price_target_low) !== null && toUsd ? n(v.price_target_low)! * toUsd : null,
          targetHigh: n(v.price_target_high) !== null && toUsd ? n(v.price_target_high)! * toUsd : null,
          upside: tgt !== null && priceInF ? tgt / priceInF - 1 : null,
        }
      : null,
  };
}
