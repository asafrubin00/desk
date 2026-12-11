import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { isOutOfDate, previousTradingDay, staleLines } from '@/lib/server/market';
import { bookAttention } from '@/lib/books/attention';
import { DEFAULT_RULES } from '@/lib/books/types';

const pts = (...dates: string[]) => ({ points: dates.map((date) => ({ date, close: 1 })) });

describe('stale prices', () => {
  it('skips weekends when finding the previous trading day', () => {
    expect(previousTradingDay(new Date('2026-10-10T12:00:00Z'))).toBe('2026-10-09'); // Sat -> Fri
    expect(previousTradingDay(new Date('2026-10-12T12:00:00Z'))).toBe('2026-10-09'); // Mon -> Fri
    expect(previousTradingDay(new Date('2026-10-14T12:00:00Z'))).toBe('2026-10-13'); // Wed -> Tue
  });

  it('a Friday close is not out of date on Saturday', () => {
    const sat = new Date('2026-10-10T12:00:00Z');
    expect(isOutOfDate(pts('2026-10-08', '2026-10-09'), sat)).toBe(false);
    expect(isOutOfDate(pts('2026-10-07', '2026-10-08'), sat)).toBe(true);
    expect(isOutOfDate(pts(), sat)).toBe(true);
  });

  it('names only the stale instruments', () => {
    const sat = new Date('2026-10-10T12:00:00Z');
    const base = { last: 1, lastAt: null, prevClose: 1, source: 't' };
    const lines = staleLines(
      [
        { symbol: 'Fresh', ...base, ...pts('2026-10-09') },
        { symbol: 'BAE Systems (BAESY)', ...base, ...pts('2026-10-06'), error: 'Yahoo responded 429' },
      ],
      undefined,
      sat,
    );
    expect(lines).toEqual(['BAE Systems (BAESY): last price is from 2026-10-06 (Yahoo responded 429).']);
  });
});

describe('alert keys', () => {
  it('are stable and unique, and results alerts keep a dated title for the history', () => {
    const now = new Date('2026-10-10T12:00:00Z');
    const items = bookAttention(
      {
        holdings: [
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          { ticker: 'JPM', name: 'JPMorgan Chase', bucket: 'core', watch: 'NII.', plan: 'Hold.', why: 'Bank.', trigger: '', alerts: [], earnings: { date: '2026-10-13', confirmed: true, time: 'before open' } } as any,
        ],
        cashShare: 0.01,
        rules: DEFAULT_RULES,
        sync: { lastAt: null, lastOk: null, error: null, added: 0 },
        reconcile: [],
        dataProblems: ['BAE Systems (BAESY): last price is from 2026-10-06.'],
      },
      now,
    );
    const keys = items.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    const jpm = items.find((i) => i.key === 'main:results:JPM:2026-10-13')!;
    expect(jpm.title).toBe('JPMorgan Chase reports in 3 days');
    expect(jpm.logTitle).toBe('JPMorgan Chase results, 13 Oct');
    const data = items.find((i) => i.key === 'main:prices')!;
    expect(data.kind).toBe('data');
    expect(data.body).toContain('BAE Systems (BAESY)');
    expect(items.find((i) => i.key === 'main:cash-floor')!.kind).toBe('flag');
  });
});
