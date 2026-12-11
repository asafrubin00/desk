import 'server-only';

// The whole-market earnings calendar (US listings), from Nasdaq.com: every company
// expected to report on a given day, with the consensus EPS forecast. One request per
// day, cached for six hours.

import { cacheGet, cacheSet } from './db';
import { fetchWithRetry } from './http';

export interface CalendarRow {
  date: string; // YYYY-MM-DD
  ticker: string;
  name: string;
  time: 'before open' | 'after close' | null;
  marketCap: number | null;
  epsForecast: number | null;
  estimates: number | null;
  lastYearEps: number | null;
  quarter: string; // "Sep/2026"
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const TTL = 6 * 3_600_000;

const money = (s: string | undefined) => {
  if (!s || s === 'N/A') return null;
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[$,()\s]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
};

export function parseCalendar(date: string, rows: Record<string, string>[]): CalendarRow[] {
  return rows
    .filter((r) => r.symbol)
    .map((r) => ({
      date,
      ticker: r.symbol.trim(),
      name: (r.name ?? r.symbol).trim(),
      time: r.time === 'time-pre-market' ? 'before open' : r.time === 'time-after-hours' ? 'after close' : null,
      marketCap: money(r.marketCap),
      epsForecast: money(r.epsForecast),
      estimates: r.noOfEsts && r.noOfEsts !== 'N/A' ? Number(r.noOfEsts) : null,
      lastYearEps: money(r.lastYearEPS),
      quarter: r.fiscalQuarterEnding ?? '',
    }));
}

async function day(date: string): Promise<{ rows: CalendarRow[]; error?: string }> {
  const key = `cal:v1:${date}`;
  const cached = await cacheGet<CalendarRow[]>(key, TTL).catch(() => null);
  if (cached?.fresh) return { rows: cached.value };
  try {
    const res = await fetchWithRetry(`https://api.nasdaq.com/api/calendar/earnings?date=${date}`, {
      provider: 'Nasdaq',
      headers: { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
      retries: 1,
      timeoutMs: 15_000,
    });
    const rows = parseCalendar(date, (await res.json())?.data?.rows ?? []);
    await cacheSet(key, rows).catch(() => {});
    return { rows };
  } catch (e) {
    if (cached) return { rows: cached.value };
    return { rows: [], error: (e as Error).message };
  }
}

/** Monday of the week containing `iso` (UTC). */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export async function earningsWeek(monday: string): Promise<{ days: string[]; rows: CalendarRow[]; errors: string[] }> {
  const days = [0, 1, 2, 3, 4].map((i) => {
    const d = new Date(`${monday}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
  const out = await Promise.all(days.map(day));
  return { days, rows: out.flatMap((o) => o.rows), errors: out.flatMap((o, i) => (o.error ? [`${days[i]}: ${o.error}`] : [])) };
}
