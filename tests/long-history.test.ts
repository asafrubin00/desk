import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const saved = new Map<string, unknown>();
vi.mock('@/lib/server/db', () => ({
  cacheGet: async (key: string) => (saved.has(key) ? { value: structuredClone(saved.get(key)), fetchedAt: new Date().toISOString(), fresh: true } : null),
  cacheSet: async (key: string, v: unknown) => void saved.set(key, structuredClone(v)),
}));
import { benchmarkPath, type PriceSeries } from '@/lib/calc/book';
import { getLongSeries, getSeries, reachesBack, withOlder } from '@/lib/server/market';

const series = (points: [string, number][], more: Partial<PriceSeries> = {}): PriceSeries => ({
  symbol: 'X', points: points.map(([date, close]) => ({ date, close })), last: points.at(-1)?.[1] ?? null, lastAt: null, prevClose: null, source: 'CNBC', ...more,
});
const today = new Date().toISOString().slice(0, 10);
const compact = (iso: string) => `${iso.replaceAll('-', '')}000000`;

function providers(nasdaq: 'answers' | 'fails') {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    if (url.includes('ts-api.cnbc.com')) return Response.json({ barData: { priceBars: [{ close: '50', tradeTime: '20241223000000' }, { close: '60', tradeTime: compact(today) }] } });
    if (url.includes('quote.cnbc.com')) return Response.json({});
    if (nasdaq === 'answers' && url.includes('/historical?assetclass=etf'))
      return Response.json({ data: { tradesTable: { rows: [{ date: '12/23/2024', close: '$100' }, { date: '01/04/2017', close: '$20' }] } } });
    if (url.includes('api.nasdaq.com')) return Response.json({ data: null });
    return new Response('', { status: 403 });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  saved.clear();
});

describe('withOlder', () => {
  it('restates older closes so the sources agree where they meet', () => {
    const s = withOlder(series([['2025-01-02', 50], ['2025-01-03', 51]]), [{ date: '2024-12-31', close: 98 }, { date: '2025-01-02', close: 100 }]);
    expect(s!.points.map((p) => p.close)).toEqual([49, 50, 51]);
  });
  it('refuses histories that never overlap', () => {
    expect(withOlder(series([['2025-01-02', 50]]), [{ date: '2020-01-02', close: 1 }])).toBeNull();
  });
});

describe('long histories', () => {
  it('adds the years CNBC leaves out, and keeps them', async () => {
    const calls = providers('answers');
    const inst = { ticker: 'LONGA', nasdaq: 'stocks' as const };
    const s = await getLongSeries(inst, '2016-01-01');
    expect(s.points.map((p) => [p.date, p.close])).toEqual([['2017-01-04', 10], ['2024-12-23', 50], [today, 60]]);
    expect(reachesBack(s, '2016-01-01')).toBe(true);
    calls.length = 0;
    expect((await getSeries(inst, '2016-01-01')).points).toHaveLength(3);
    expect(calls).toHaveLength(0);
  });
  it('gives what it has when no source goes further back, and says so', async () => {
    providers('fails');
    const s = await getLongSeries({ ticker: 'LONGB', nasdaq: 'stocks' }, '2016-01-01');
    expect(s.points[0].date).toBe('2024-12-23');
    expect(reachesBack(s, '2016-01-01')).toBe(false);
  });
});

describe('benchmarkPath', () => {
  it('gives no return when its prices start long after the period does', () => {
    const b = series([['2024-12-23', 100], ['2024-12-24', 110]]);
    expect(benchmarkPath(b, '2023-08-30', '2024-12-24').ret).toBeNull();
    expect(benchmarkPath(b, '2024-12-20', '2024-12-24').ret).toBeCloseTo(0.1);
  });
});

describe('a ticker no provider has', () => {
  it('is not looked up again on every page load', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', async () => (calls++, new Response('', { status: 404 })));
    const first = await getSeries({ ticker: 'GONE', nasdaq: 'stocks' }, '2024-01-01');
    expect(first.error).toBeTruthy();
    const after = calls;
    expect(after).toBeGreaterThan(0);
    const again = await getSeries({ ticker: 'GONE', nasdaq: 'stocks' }, '2024-01-01');
    expect(again).toEqual(first);
    expect(calls).toBe(after);
  });
});
