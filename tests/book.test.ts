import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '@/lib/books/types';
import { benchmarkPath, cashOn, summarise, timeWeighted, valueSeries, type PriceSeries } from '@/lib/calc/book';

const flat = (symbol: string, close: number, dates: string[]): PriceSeries => ({
  symbol, points: dates.map((date) => ({ date, close })), last: close, lastAt: null, prevClose: close, source: 'test',
});

describe('returns', () => {
  const days = ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06'];

  it('ignores money added when measuring performance', () => {
    const e: LedgerEntry[] = [
      { id: 'a', date: '2026-01-01', account: 'A', kind: 'deposit', amount: 1000 },
      { id: 'b', date: '2026-01-01', account: 'A', kind: 'buy', ticker: 'X', qty: 10, price: 100, amount: -1000 },
      { id: 'c', date: '2026-01-05', account: 'A', kind: 'deposit', amount: 5000 },
    ];
    const px: Record<string, PriceSeries> = {
      X: { symbol: 'X', points: [{ date: '2026-01-01', close: 100 }, { date: '2026-01-02', close: 110 }, { date: '2026-01-05', close: 110 }, { date: '2026-01-06', close: 121 }], last: 121, lastAt: null, prevClose: 110, source: 't' },
    };
    const v = valueSeries(e, px, '2026-01-06');
    expect(v.map((p) => p.value)).toEqual([1000, 1100, 6100, 6210]);
    // +10%, then flat with a deposit, then 6210/6100.
    const r = timeWeighted(v, '2026-01-02', '2026-01-06');
    expect(r.ret).toBeCloseTo(1.1 * (6210 / 6100) - 1, 12);
    expect(cashOn(e, '2026-01-05')).toBe(5000);
  });

  it('a flat price means a flat benchmark', () => {
    const b = benchmarkPath(flat('S', 50, days), '2026-01-02', '2026-01-06');
    expect(b.ret).toBe(0);
  });

  it('marks a sale against average cost', () => {
    const e: LedgerEntry[] = [
      { id: 'a', date: '2026-01-01', account: 'A', kind: 'deposit', amount: 2000 },
      { id: 'b', date: '2026-01-01', account: 'A', kind: 'buy', ticker: 'X', qty: 10, price: 100, amount: -1000 },
      { id: 'c', date: '2026-01-02', account: 'A', kind: 'buy', ticker: 'X', qty: 10, price: 80, amount: -800 },
      { id: 'd', date: '2026-01-05', account: 'A', kind: 'sell', ticker: 'X', qty: 5, price: 120, amount: 600 },
    ];
    const s = summarise(e, { X: flat('X', 120, days) }, () => 'A');
    expect(s.realisedGain).toBeCloseTo(600 - 5 * 90, 9);
    expect(s.positions[0].qty).toBe(15);
    expect(s.positions[0].cost).toBeCloseTo(15 * 90, 9);
  });
});

describe('trading costs in the account currency', () => {
  it('counts the gap between cash paid and shares × price as trading costs, only when priced in the account currency', () => {
    const e: LedgerEntry[] = [
      { id: 'a', date: '2026-01-01', account: 'T212', kind: 'deposit', amount: 1000 },
      { id: 'b', date: '2026-01-01', account: 'T212', kind: 'buy', ticker: 'X', qty: 10, price: 50, currency: 'GBP', amount: -501.5 },
      { id: 'c', date: '2026-01-01', account: 'T212', kind: 'buy', ticker: 'Y', qty: 1, price: 100, currency: 'USD', amount: -80 },
    ];
    const s = summarise(e, {}, () => 'T212', 'GBP');
    expect(s.tradingFees).toBeCloseTo(1.5, 9);
    expect(s.cash).toBeCloseTo(418.5, 9);
  });
});

describe('time-weighted return through an emptied account', () => {
  it('ignores days when the account is all but empty instead of compounding noise', async () => {
    const { timeWeighted } = await import('@/lib/calc/book');
    const s = [
      { date: '2026-01-01', value: 1000, flow: 1000 },
      { date: '2026-01-02', value: 1100, flow: 0 }, // +10%
      { date: '2026-01-03', value: 0.5, flow: -1100 }, // sold out and withdrew
      { date: '2026-01-04', value: 1.0, flow: 0 }, // pennies: not a +100% day
      { date: '2026-01-05', value: 2001, flow: 2000 }, // back in
      { date: '2026-01-06', value: 2201.1, flow: 0 }, // +10%
    ];
    const r = timeWeighted(s, '2026-01-01', '2026-01-06').ret!;
    expect(r).toBeGreaterThan(0.2);
    expect(r).toBeLessThan(0.23);
  });
});

describe('weekend deposits', () => {
  it('counts a Saturday deposit as money in on Monday, not as a gain', async () => {
    const { valueSeries, timeWeighted } = await import('@/lib/calc/book');
    const e = [
      { id: '1', date: '2024-12-19', account: 'T212', kind: 'deposit' as const, amount: 1000 },
      { id: '2', date: '2024-12-21', account: 'T212', kind: 'deposit' as const, amount: 500 }, // a Saturday
    ];
    const s = valueSeries(e, {}, '2024-12-24');
    expect(s.find((p) => p.date === '2024-12-23')!.flow).toBe(500);
    expect(timeWeighted(s, '2024-12-19', '2024-12-24').ret).toBeCloseTo(0, 10);
  });
});
