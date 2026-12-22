import 'server-only';

// Long price history for the Playground: total-return indexes in US dollars.
//
// Yahoo's adjusted close already reinvests dividends. When Yahoo won't answer (it often
// refuses cloud servers), we fall back to the Desk's price feed plus Nasdaq's dividend
// history for US listings, and failing that to price only, flagged as such.
// Non-dollar listings are converted at the European Central Bank's daily rates.

import type { Series } from '../calc/backtest';
import { COUNTRY_INFO, countryOf } from '../ticker';
import { cacheGet, cacheSet } from './db';
import { fetchWithRetry } from './http';
import { getLongSeries, isOutOfDate, reachesBack, yahooSymbol } from './market';

export const HISTORY_FROM = '2016-01-01';
const TTL = 12 * 3_600_000;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const NASDAQ_HEADERS = { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };

export interface History extends Series {
  ticker: string;
  /** Listing currency the index was converted from. */
  currency: string;
  dividends: boolean;
  source: string;
  error?: string;
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** Pence and cents quotes → pounds and rand. */
function unit(ccy: string): { ccy: string; scale: number } {
  if (ccy === 'GBp' || ccy === 'GBX') return { ccy: 'GBP', scale: 0.01 };
  if (ccy === 'ZAc' || ccy === 'ZAC') return { ccy: 'ZAR', scale: 0.01 };
  if (ccy === 'ILA') return { ccy: 'ILS', scale: 0.01 };
  return { ccy: ccy.toUpperCase(), scale: 1 };
}

async function yahooTr(ticker: string): Promise<{ dates: string[]; v: number[]; currency: string } | null> {
  const sym = yahooSymbol(ticker);
  for (const host of ['query1', 'query2']) {
    const res = await fetchWithRetry(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&period1=${Math.floor(Date.parse(`${HISTORY_FROM}T00:00:00Z`) / 1000)}&period2=${Math.floor(Date.now() / 1000) + 86400}&events=div,split`, {
      provider: 'Yahoo Finance',
      headers: { 'User-Agent': UA },
      retries: 1,
      timeoutMs: 15_000,
    }).catch(() => null);
    if (!res?.ok) continue;
    const r = (await res.json().catch(() => null))?.chart?.result?.[0];
    const ts: number[] = r?.timestamp ?? [];
    const adj: (number | null)[] = r?.indicators?.adjclose?.[0]?.adjclose ?? r?.indicators?.quote?.[0]?.close ?? [];
    if (!ts.length) continue;
    const off = (r.meta?.gmtoffset ?? 0) as number;
    const dates: string[] = [];
    const v: number[] = [];
    ts.forEach((t, i) => {
      const c = adj[i];
      if (c === null || c === undefined || !Number.isFinite(c) || c <= 0) return;
      const d = new Date((t + off) * 1000).toISOString().slice(0, 10);
      if (dates.at(-1) === d) v[v.length - 1] = c;
      else {
        dates.push(d);
        v.push(c);
      }
    });
    return { dates, v, currency: r.meta?.currency ?? 'USD' };
  }
  return null;
}

/** Dividends by ex-date; null when Nasdaq has none for it, undefined when it didn't answer. */
async function nasdaqDividends(ticker: string): Promise<Map<string, number> | null | undefined> {
  type Row = { exOrEffDate?: string; amount?: string; type?: string };
  const answers = await Promise.all(
    ['stocks', 'etf'].map((cls) =>
      fetchWithRetry(`https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/dividends?assetclass=${cls}`, { provider: 'Nasdaq', headers: NASDAQ_HEADERS, retries: 1, timeoutMs: 6_000 })
        .then((r) => (r.ok ? r.json() : undefined))
        .then((j): Row[] | undefined => (j && typeof j === 'object' ? (j.data?.dividends?.rows ?? []) : undefined))
        .catch(() => undefined),
    ),
  );
  for (const rows of answers) {
    if (!rows?.length) continue;
    const m = new Map<string, number>();
    for (const r of rows) {
      const d = r.exOrEffDate?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const a = Number(String(r.amount ?? '').replace(/[$,]/g, ''));
      if (d && Number.isFinite(a) && a > 0) m.set(`${d[3]}-${d[1]}-${d[2]}`, (m.get(`${d[3]}-${d[1]}-${d[2]}`) ?? 0) + a);
    }
    return m;
  }
  return answers.every((a) => a) ? null : undefined;
}

/** Price series plus reinvested dividends (paid on the ex-date) as an index. */
export function withDividends(points: { date: string; close: number }[], divs: Map<string, number>): { dates: string[]; v: number[] } {
  const dates: string[] = [];
  const v: number[] = [];
  let idx = points[0]?.close ?? 0;
  points.forEach((p, i) => {
    if (i > 0) {
      const prev = points[i - 1].close;
      // Dividends going ex between the two closes count on this day.
      let div = 0;
      for (const [d, a] of divs) if (d > points[i - 1].date && d <= p.date) div += a;
      idx *= (p.close + div) / prev;
    }
    dates.push(p.date);
    v.push(idx);
  });
  return { dates, v };
}

async function fxHistory(ccy: string): Promise<Series | null> {
  if (ccy === 'USD') return null;
  const key = `fxh:v1:${ccy}`;
  const hit = await cacheGet<Series>(key, TTL).catch(() => null);
  if (hit?.fresh) return hit.value;
  try {
    const res = await fetchWithRetry(`https://api.frankfurter.dev/v1/${HISTORY_FROM}..?base=USD&symbols=${ccy}`, { provider: 'Frankfurter', retries: 1, timeoutMs: 15_000 });
    const j = await res.json();
    const days = Object.keys(j?.rates ?? {}).sort();
    const s: Series = { dates: [], v: [] };
    for (const d of days) {
      const r = j.rates[d]?.[ccy];
      if (r > 0) {
        s.dates.push(d);
        s.v.push(r);
      }
    }
    // Today's rate, if the series hasn't caught up yet.
    const latest = await fetchWithRetry(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${ccy}`, { provider: 'Frankfurter', retries: 1, timeoutMs: 8000 })
      .then((r) => r.json())
      .catch(() => null);
    if (latest?.date && latest.rates?.[ccy] > 0 && latest.date > (s.dates.at(-1) ?? '')) {
      s.dates.push(latest.date);
      s.v.push(latest.rates[ccy]);
    }
    if (s.dates.length) await cacheSet(key, s).catch(() => {});
    return s.dates.length ? s : (hit?.value ?? null);
  } catch {
    return hit?.value ?? null;
  }
}

/** Rand (or any currency) per dollar by day since 2016. */
export async function perUsdHistory(ccy = 'ZAR'): Promise<Series> {
  return (await fxHistory(ccy)) ?? { dates: [], v: [] };
}

function toUsd(s: { dates: string[]; v: number[] }, fx: Series | null): { dates: string[]; v: number[] } {
  if (!fx?.dates.length) return s;
  const v: number[] = [];
  let i = 0;
  for (let t = 0; t < s.dates.length; t++) {
    while (i + 1 < fx.dates.length && fx.dates[i + 1] <= s.dates[t]) i++;
    v.push(s.v[t] / fx.v[i]);
  }
  return { dates: s.dates, v };
}

export async function trHistory(ticker: string): Promise<History> {
  const key = `trh:v2:${ticker}`;
  const hit = await cacheGet<History>(key, TTL).catch(() => null);
  if (hit?.fresh) return hit.value;
  const cc = countryOf(ticker);
  let raw: { dates: string[]; v: number[]; currency: string } | null = null;
  let dividends = true;
  // Only a complete answer is kept for hours; a short or stale one is tried again next time.
  let complete = true;
  let source = 'Yahoo Finance (dividends reinvested)';
  try {
    raw = await yahooTr(ticker);
  } catch {
    raw = null;
  }
  if (!raw) {
    const s = await getLongSeries({ ticker, nasdaq: cc ? null : 'stocks' }, HISTORY_FROM).catch(() => null);
    if (s?.points.length) {
      const divs = cc ? null : await nasdaqDividends(ticker).catch(() => null);
      dividends = !!divs;
      complete = divs !== undefined && reachesBack(s, HISTORY_FROM) && !isOutOfDate(s);
      source = divs ? `${s.source} with Nasdaq dividends reinvested` : `${s.source} (price only, dividends not included)`;
      raw = { ...(divs ? withDividends(s.points, divs) : { dates: s.points.map((p) => p.date), v: s.points.map((p) => p.close) }), currency: cc ? (COUNTRY_INFO[cc]?.[1] ?? 'USD') : 'USD' };
    }
  }
  if (!raw?.dates.length) {
    const out: History = { ticker, dates: [], v: [], currency: 'USD', dividends: false, source: 'none', error: 'No price history found.' };
    return hit?.value ?? out;
  }
  const u = unit(raw.currency);
  const scaled = { dates: raw.dates, v: raw.v.map((x) => x * u.scale) };
  const usd = toUsd(scaled, await fxHistory(u.ccy));
  // Rebase to 100 on the first day: only the shape matters, and it keeps the payload small.
  const b = usd.v[0];
  const out: History = { ticker, dates: usd.dates, v: usd.v.map((x) => r4((x / b) * 100)), currency: u.ccy, dividends, source };
  if (complete) await cacheSet(key, out).catch(() => {});
  return out;
}

/** Benchmarks, each tracked through a fund with dividends: MSCI World (iShares URTH, per the IPS), S&P 500 (SPY), Nasdaq 100 (QQQ), FTSE 100 (iShares ISF in London, converted to dollars). */
export const BENCHMARKS: Record<string, string> = { 'MSCI World': 'URTH', 'S&P 500': 'SPY', 'Nasdaq 100': 'QQQ', 'FTSE 100': 'ISF-GB' };
export const DEFAULT_BENCHMARKS = ['MSCI World', 'S&P 500'];
