import 'server-only';

// SEC EDGAR access: ticker map, company submissions (identity and filing index),
// XBRL company facts, and filing documents. All free and keyless; SEC requires a
// descriptive User-Agent with a contact address and asks for ≤10 requests/second.

import type { CompanyFacts } from './xbrl';
import { fetchWithRetry, ProviderError } from './http';
import { cacheGet, cacheSet } from './db';

const UA = process.env.SEC_USER_AGENT ?? 'Desk internal research (contact: set SEC_USER_AGENT)';
const HOUR = 3_600_000;

async function secJson<T>(url: string): Promise<T> {
  const res = await fetchWithRetry(url, { provider: 'SEC EDGAR', headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (res.status === 404) throw new ProviderError('Not found on SEC EDGAR', 404, 'SEC EDGAR');
  if (!res.ok) throw new ProviderError(`SEC EDGAR responded ${res.status}`, res.status, 'SEC EDGAR');
  return res.json() as Promise<T>;
}

// ---------------------------------------------------------------- ticker map
type TickerMap = Record<string, { cik: number; name: string }>;
let tickerMem: { at: number; map: TickerMap } | null = null;

async function tickerMap(): Promise<TickerMap> {
  if (tickerMem && Date.now() - tickerMem.at < 24 * HOUR) return tickerMem.map;
  const cached = await cacheGet<TickerMap>('sec:tickers', 24 * HOUR);
  if (cached?.fresh) {
    tickerMem = { at: Date.parse(cached.fetchedAt), map: cached.value };
    return cached.value;
  }
  try {
    const raw = await secJson<Record<string, { cik_str: number; ticker: string; title: string }>>(
      'https://www.sec.gov/files/company_tickers.json',
    );
    const map: TickerMap = {};
    for (const e of Object.values(raw)) map[e.ticker.toUpperCase()] = { cik: e.cik_str, name: e.title };
    await cacheSet('sec:tickers', map);
    tickerMem = { at: Date.now(), map };
    return map;
  } catch (err) {
    // A stale map is far better than none; tickers rarely change.
    if (cached) return cached.value;
    throw err;
  }
}

export async function lookupTicker(ticker: string): Promise<{ cik: number; name: string; ticker: string } | null> {
  const t = ticker.trim().toUpperCase();
  const map = await tickerMap();
  const hit = map[t] ?? map[t.replace('.', '-')];
  return hit ? { ...hit, ticker: map[t] ? t : t.replace('.', '-') } : null;
}

// --------------------------------------------------------------- submissions
export interface Submissions {
  cik: string;
  name: string;
  entityType: string | null;
  sic: string | null;
  sicDescription: string | null;
  tickers: string[];
  exchanges: string[];
  fiscalYearEnd: string | null;
  stateOfIncorporation: string | null;
  category: string | null;
  addresses?: { business?: { city?: string | null; stateOrCountry?: string | null; stateOrCountryDescription?: string | null } };
  filings: {
    recent: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      form: string[];
      primaryDocument: string[];
      /** 8-K item numbers, e.g. "2.02,9.01". */
      items?: string[];
    };
  };
}

export async function submissions(cik: number): Promise<Submissions> {
  const key = `sec:submissions:v2:${cik}`;
  const cached = await cacheGet<Submissions>(key, 6 * HOUR);
  if (cached?.fresh) return cached.value;
  try {
    const s = await secJson<Submissions>(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`);
    // Keep only what we use; the full record can be large.
    const r = s.filings.recent;
    const slim: Submissions = {
      ...s,
      filings: {
        recent: {
          accessionNumber: r.accessionNumber,
          filingDate: r.filingDate,
          reportDate: r.reportDate,
          form: r.form,
          primaryDocument: r.primaryDocument,
          items: r.items,
        },
      },
    };
    await cacheSet(key, slim);
    return slim;
  } catch (err) {
    if (cached) return cached.value;
    throw err;
  }
}

export function filingUrl(cik: number, accn: string, primaryDocument?: string | null): string {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replace(/-/g, '')}`;
  return primaryDocument ? `${folder}/${primaryDocument}` : `${folder}/${accn}-index.htm`;
}

export function urlResolver(cik: number, subs: Submissions | null) {
  const docs = new Map<string, string>();
  if (subs) {
    const r = subs.filings.recent;
    r.accessionNumber.forEach((a, i) => docs.set(a, r.primaryDocument[i]));
  }
  return (accn: string) => filingUrl(cik, accn, docs.get(accn));
}

// ------------------------------------------------------------- company facts
const factsMem = new Map<number, { at: number; facts: CompanyFacts | null }>();

/** Company facts, or null if the registrant publishes no XBRL data. Held in memory for an hour. */
export async function companyFacts(cik: number): Promise<CompanyFacts | null> {
  const hit = factsMem.get(cik);
  if (hit && Date.now() - hit.at < HOUR) return hit.facts;
  let facts: CompanyFacts | null;
  try {
    facts = await secJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`);
  } catch (err) {
    if (err instanceof ProviderError && err.status === 404) facts = null;
    else throw err;
  }
  factsMem.set(cik, { at: Date.now(), facts });
  if (factsMem.size > 12) factsMem.delete(factsMem.keys().next().value!);
  return facts;
}

// A ticker can map to an entity that holds the listing but not the history (XOM maps
// to ExxonMobil Holdings Corp; the 10-Ks sit under Exxon Mobil Corp). EDGAR's company
// search, restricted to 10-K filers, finds the registrant with the history.
const SUFFIXES = /\b(holdings?|corp(oration)?|inc(orporated)?|company|co|group|plc|ltd|limited|llc|lp|nv|sa|ag|the)\b\.?/gi;
const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export async function findFilingEntity(name: string, excludeCik: number): Promise<{ cik: number; name: string } | null> {
  const stripped = name.replace(SUFFIXES, ' ').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const first = stripped.split(' ')[0] ?? '';
  const terms = [...new Set([stripped, first, first.slice(0, 8), first.slice(0, 6), first.slice(0, 5)])].filter((t) => t.length >= 4);
  for (const term of terms) {
    let xml: string;
    try {
      const res = await fetchWithRetry(
        `https://www.sec.gov/cgi-bin/browse-edgar?company=${encodeURIComponent(term)}&type=10-K&dateb=&owner=include&count=10&action=getcompany&output=atom`,
        { provider: 'SEC EDGAR', headers: { 'User-Agent': UA }, retries: 1 },
      );
      if (!res.ok) continue;
      xml = await res.text();
    } catch {
      continue;
    }
    const ciks = [...xml.matchAll(/<cik>(\d+)<\/cik>/g)].map((m) => +m[1]);
    const names = [...xml.matchAll(/<conformed-name>([^<]+)<\/conformed-name>/g)].map((m) => m[1]);
    for (let i = 0; i < ciks.length; i++) {
      if (ciks[i] !== excludeCik && names[i] && squash(names[i]).startsWith(squash(term))) return { cik: ciks[i], name: names[i] };
    }
  }
  return null;
}

// ------------------------------------------------------------ filing text
/** Plain text of a filing's primary document, cached permanently (filings do not change). */
export async function filingText(url: string): Promise<string> {
  const key = `sec:doc:v2:${url}`;
  const cached = await cacheGet<{ text: string }>(key, Number.MAX_SAFE_INTEGER);
  if (cached) return cached.value.text;
  const res = await fetchWithRetry(url, { provider: 'SEC EDGAR', headers: { 'User-Agent': UA }, timeoutMs: 45_000 });
  if (!res.ok) throw new ProviderError(`Could not fetch filing document (${res.status})`, res.status, 'SEC EDGAR');
  const html = await res.text();
  const text = htmlToText(html);
  await cacheSet(key, { text });
  return text;
}

export function htmlToText(html: string): string {
  return html
    .replace(/<ix:header>[\s\S]*?<\/ix:header>/gi, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    // Inline tags render without a gap, so removing them must not insert one:
    // Microsoft sets the first letter of each heading in its own span, which a
    // blanket replacement turned into "B USINESS".
    .replace(/<\/?(span|font|b|i|u|em|strong|a|sup|sub|small|ix:[a-z]+)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#8217;|&rsquo;/g, '’')
    .replace(/&#8216;|&lsquo;/g, '‘')
    .replace(/&#8220;|&ldquo;/g, '“')
    .replace(/&#8221;|&rdquo;/g, '”')
    .replace(/&#8212;|&mdash;/g, '-')
    .replace(/&#8211;|&ndash;/g, '–')
    .replace(/&#\d+;/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}
