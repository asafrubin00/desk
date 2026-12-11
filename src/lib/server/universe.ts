import 'server-only';

// Sector, industry, country, market value and P/E for the companies we follow.
// Sector, industry, country and market value come from Nasdaq's stock screener (one
// download covers every US listing, refreshed twice a day); P/E from Nasdaq's analyst
// pages (last year's actual and next year's estimate, from Zacks). OTC and foreign
// listings the screener misses fall back to the Nasdaq summary and a short country list.

import { after } from 'next/server';
import { cacheGet, cacheSet } from './db';
import { fetchWithRetry } from './http';
import { getNasdaqSummary } from './market';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const HEADERS = { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };
const HOUR = 3_600_000;

export interface Fundamentals {
  sector: string | null;
  industry: string | null;
  country: string | null;
  marketCap: number | null;
  pe: number | null; // price ÷ last financial year's actual EPS
  fwdPe: number | null; // price ÷ next financial year's consensus EPS
}

// Where the screener has no country (OTC ADRs, non-US listings).
const COUNTRY: Record<string, string> = { BAESY: 'United Kingdom', SBGSY: 'France', GALD: 'Switzerland', RHHBY: 'Switzerland', NSRGY: 'Switzerland' };
// Where the screener has no sector (OTC ADRs, non-US listings, a few odd share classes).
const SECTOR: Record<string, [sector: string, industry: string]> = {
  'BRK.B': ['Finance', 'Diversified holding company (insurance, rail, energy)'],
  BAESY: ['Industrials', 'Aerospace and defence'],
  SBGSY: ['Industrials', 'Electrical equipment'],
  'RR.-GB': ['Industrials', 'Aero engines and power systems'],
  GALD: ['Health Care', 'Dermatology'],
};
const SUFFIX_COUNTRY: Record<string, string> = { GB: 'United Kingdom', FR: 'France', DE: 'Germany', CH: 'Switzerland', NL: 'Netherlands', JP: 'Japan', HK: 'Hong Kong', ZA: 'South Africa', SW: 'Switzerland' };

/** Stale-while-revalidate: a stale value is used at once and refreshed after the response. */
async function swr<T>(key: string, maxAgeMs: number, fetcher: () => Promise<T | null>): Promise<T | null> {
  const hit = await cacheGet<T>(key, maxAgeMs).catch(() => null);
  const refresh = async () => {
    const v = await fetcher().catch(() => null);
    if (v !== null) await cacheSet(key, v).catch(() => {});
    return v;
  };
  // Past its age: show it and refresh after the page is sent. Very old means background
  // refreshes aren't getting done, so wait for a fresh copy instead.
  if (hit && Date.now() - Date.parse(hit.fetchedAt) < 4 * maxAgeMs) {
    if (!hit.fresh) after(() => refresh().then(() => undefined));
    return hit.value;
  }
  if (hit) return (await refresh()) ?? hit.value;
  return refresh();
}

type ScreenerRow = [sector: string, industry: string, country: string, marketCap: number];
let memo: { at: number; map: Record<string, ScreenerRow> } | null = null;

async function screener(): Promise<Record<string, ScreenerRow>> {
  if (memo && Date.now() - memo.at < HOUR) return memo.map;
  const map =
    (await swr<Record<string, ScreenerRow>>('nasdaq:screener:v1', 12 * HOUR, async () => {
      const res = await fetchWithRetry('https://api.nasdaq.com/api/screener/stocks?tableonly=true&download=true', { provider: 'Nasdaq', headers: HEADERS, retries: 1, timeoutMs: 30_000 });
      const rows = (await res.json())?.data?.rows as { symbol: string; sector: string; industry: string; country: string; marketCap: string }[] | undefined;
      if (!rows?.length) return null;
      const out: Record<string, ScreenerRow> = {};
      for (const r of rows) out[r.symbol.replace('/', '.').toUpperCase()] = [r.sector?.trim() ?? '', r.industry?.trim() ?? '', r.country?.trim() ?? '', Number(r.marketCap) || 0];
      return out;
    })) ?? {};
  memo = { at: Date.now(), map };
  return map;
}

function pe(ticker: string): Promise<{ pe: number | null; fwdPe: number | null } | null> {
  return swr(`nasdaq:pe:v1:${ticker}`, 12 * HOUR, async () => {
    const res = await fetchWithRetry(`https://api.nasdaq.com/api/analyst/${encodeURIComponent(ticker)}/peg-ratio`, { provider: 'Nasdaq', headers: HEADERS, retries: 0, timeoutMs: 8_000 });
    const chart = (await res.json())?.data?.per?.peRatioChart as { x: string; y: number }[] | undefined;
    if (!chart) return { pe: null, fwdPe: null };
    const actual = chart.filter((c) => /actual/i.test(c.x)).at(-1)?.y;
    const est = chart.find((c) => /estimate/i.test(c.x))?.y;
    // Earnings near zero give meaningless multiples (9,000x); those are left blank.
    const ok = (n: number | undefined) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 500 ? n : null);
    return { pe: ok(actual), fwdPe: ok(est) };
  });
}

/** Fundamentals for each ticker. Funds get sector "Fund" and no P/E. */
export async function fundamentals(list: { ticker: string; fund: boolean }[]): Promise<Record<string, Fundamentals>> {
  const scr = await screener();
  const out: Record<string, Fundamentals> = {};
  const stocks = list.filter((x) => !x.fund && /^[A-Z.]+$/.test(x.ticker));
  const pes: Record<string, { pe: number | null; fwdPe: number | null } | null> = {};
  const sane = (n: number | null | undefined) => (typeof n === 'number' && n >= 1 && n < 500 ? n : null); // under 1x is a data error (e.g. EPS before a share split)
  for (let i = 0; i < stocks.length; i += 8) {
    const batch = stocks.slice(i, i + 8);
    const got = await Promise.all(batch.map((s) => (scr[s.ticker] ? pe(s.ticker) : Promise.resolve(null))));
    batch.forEach((s, j) => (pes[s.ticker] = got[j]));
  }
  // Companies the screener doesn't list get Nasdaq's own summary, all looked up together.
  const missing = list.filter(({ ticker, fund }) => !fund && !scr[ticker] && !SECTOR[ticker] && /^[A-Z]+$/.test(ticker));
  const sums = new Map(await Promise.all(missing.map(async ({ ticker }) => [ticker, await getNasdaqSummary(ticker).catch(() => null)] as const)));
  for (const { ticker, fund } of list) {
    const row = scr[ticker];
    const suffix = ticker.match(/-([A-Z]{2})$/)?.[1];
    let f: Fundamentals = {
      sector: fund ? 'Fund' : row?.[0] || SECTOR[ticker]?.[0] || null,
      industry: fund ? null : row?.[1] || SECTOR[ticker]?.[1] || null,
      country: fund ? null : row?.[2] || COUNTRY[ticker] || (suffix ? SUFFIX_COUNTRY[suffix] ?? null : null),
      marketCap: fund ? null : row?.[3] || null,
      pe: sane(pes[ticker]?.pe),
      fwdPe: sane(pes[ticker]?.fwdPe),
    };
    const s = sums.get(ticker);
    if (s) f = { ...f, sector: s.sector, industry: s.industry, marketCap: s.marketCap };
    out[ticker] = f;
  }
  return out;
}
