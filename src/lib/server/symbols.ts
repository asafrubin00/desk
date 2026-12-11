import 'server-only';

// Company search by name or ticker, for "Add a company". CNBC's symbol lookup covers
// US exchanges, US over-the-counter ADRs and foreign listings, and its symbols are the
// ones our CNBC price feed takes (AAPL, BAESY, GALD-CH, BA.-GB). Nasdaq's autocomplete
// is the fallback for US listings.

import { fetchWithRetry } from './http';
import { tvSearch } from './tradingview';
import { canonTicker } from '../ticker';

export interface SymbolMatch {
  ticker: string;
  name: string;
  exchange: string;
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MAJOR_US = /^(NASDAQ|NYSE|NYSE American|NYSE Arca|BATS|Cboe)/i;

export function rankMatches(query: string, rows: SymbolMatch[], home: Set<string> = new Set()): SymbolMatch[] {
  const qy = query.trim().toUpperCase();
  // A company's home listing ranks with US listings, ahead of foreign copies and over-the-counter ADRs.
  const words = qy.toLowerCase().split(/\s+/).filter(Boolean);
  const named = (r: SymbolMatch) => words.every((w) => r.name.toLowerCase().includes(w));
  const score = (r: SymbolMatch) =>
    (r.ticker === qy ? 0 : named(r) ? 10 : 20) + (MAJOR_US.test(r.exchange) ? 0 : home.has(r.ticker) ? 1 : /OTC/i.test(r.exchange) ? 3 : 2);
  const seen = new Set<string>();
  return rows
    // Drop secondary cross-listings (Frankfurt, Milan "1XXX-IT", London "0XXX-GB") that only add noise.
    .filter((r) => !/-FF$/.test(r.ticker) && !/^\d+[A-Z]/.test(r.ticker) && !r.ticker.includes("'"))
    // Leveraged products and notes that merely track a company.
    .filter((r) => !/\b(ETP|ETN|leverage[d]?|[23]x (long|short)|short|tracker)\b/i.test(r.name))
    .filter((r) => (seen.has(r.ticker) ? false : (seen.add(r.ticker), true)))
    .map((r, i) => ({ r, s: score(r) * 100 + i }))
    .sort((a, b) => a.s - b.s)
    .slice(0, 8)
    .map((x) => x.r);
}

async function fromCnbc(query: string): Promise<SymbolMatch[]> {
  const res = await fetchWithRetry(
    `https://symlookup.cnbc.com/symservice/symlookup.do?prefix=${encodeURIComponent(query)}&partnerid=20064&pgok=1&pgsize=20`,
    { provider: 'CNBC', headers: { 'User-Agent': UA }, retries: 1, timeoutMs: 8000 },
  );
  const j = (await res.json().catch(() => null)) as Record<string, string>[] | null;
  if (!Array.isArray(j)) return [];
  return j
    .slice(1)
    .filter((x) => x.symbolName && x.companyName && /^(STOCK|ETF|CSRT|ADR|FUND)$/i.test(x.issueType ?? 'STOCK'))
    .map((x) => ({ ticker: x.symbolName, name: x.companyName, exchange: x.exchangeName ?? '' }));
}

async function fromNasdaq(query: string): Promise<SymbolMatch[]> {
  const res = await fetchWithRetry(`https://api.nasdaq.com/api/autocomplete/slookup/10?search=${encodeURIComponent(query)}`, {
    provider: 'Nasdaq',
    headers: { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
    retries: 1,
    timeoutMs: 8000,
  });
  const rows = ((await res.json().catch(() => null))?.data ?? []) as { symbol: string; name: string; exchange: string }[];
  return rows.map((r) => ({ ticker: r.symbol, name: r.name.replace(/ (Common Stock|Common Shares|Ordinary Shares|American Depositary Shares.*)$/i, ''), exchange: r.exchange }));
}

// Yahoo exchange suffix -> CNBC-style country suffix and exchange name, for home listings
// CNBC's lookup leaves out (it has no Johannesburg listings at all).
const YAHOO_HOME: Record<string, [string, string]> = { JO: ['ZA', 'Johannesburg Stock Exchange'] };

/** Home listings from Yahoo's search that CNBC is missing, as CNBC-style symbols (FSR.JO -> FSR-ZA). */
export function yahooHomeListings(quotes: { symbol?: string; shortname?: string; longname?: string; quoteType?: string }[]): SymbolMatch[] {
  const out: SymbolMatch[] = [];
  for (const q of quotes) {
    const m = q.symbol?.match(/^([A-Z0-9]+)\.([A-Z]{1,2})$/);
    if (!m || q.quoteType !== 'EQUITY' || !YAHOO_HOME[m[2]]) continue;
    // Exchange-traded notes and funds are listed as equities too; leave them out.
    if (/\b(ETN|ETF|ETP|notes?)\b/i.test(`${q.shortname ?? ''} ${q.longname ?? ''}`) || m[1].length > 6) continue;
    const name = (q.longname ?? q.shortname ?? m[1]).replace(/\s+/g, ' ').trim();
    out.push({ ticker: canonTicker(`${m[1]}-${YAHOO_HOME[m[2]][0]}`), name, exchange: YAHOO_HOME[m[2]][1] });
  }
  return out;
}

async function fromYahoo(query: string): Promise<SymbolMatch[]> {
  const res = await fetchWithRetry(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0`, {
    provider: 'Yahoo Finance',
    headers: { 'User-Agent': UA },
    retries: 1,
    timeoutMs: 8000,
  });
  return yahooHomeListings(((await res.json().catch(() => null))?.quotes ?? []) as never[]);
}

export async function searchSymbols(query: string): Promise<SymbolMatch[]> {
  if (query.trim().length < 2) return [];
  // Three sources at once: any one of them can be down or blocked from our server.
  const [cnbc, yahoo, tv] = await Promise.all([fromCnbc(query).catch(() => []), fromYahoo(query).catch(() => []), tvSearch(query).catch(() => [])]);
  const home = [...tv, ...yahoo];
  if (cnbc.length || home.length) return rankMatches(query, [...home, ...cnbc], new Set(home.map((h) => h.ticker)));
  return rankMatches(query, await fromNasdaq(query).catch(() => []));
}
