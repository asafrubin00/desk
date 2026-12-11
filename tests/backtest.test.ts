import { describe, expect, it } from 'vitest';
import { align, backtest, stats, type Series } from '@/lib/calc/backtest';
import { withDividends } from '@/lib/server/history';
import { blankSketch, planFromSketch, sketchChecks, sketchFromPlan } from '@/lib/sketch';
import { DEFAULT_PORTFOLIO } from '@/lib/assessment';

const days = ['2024-12-31', '2025-01-02', '2025-03-31', '2025-04-01', '2025-12-31', '2026-01-02'];
const flat = (v: number): Series => ({ dates: days, v: days.map(() => v) });
const fx: Series = { dates: days, v: [18, 18, 18, 18, 18, 20] };

describe('back-test', () => {
  it('buys, holds and leaves the rest in cash', () => {
    const a: Series = { dates: days, v: [100, 100, 110, 110, 120, 150] };
    const r = backtest({ positions: [{ id: '1', ticker: 'A', weight: 0.5 }], series: { A: a }, fx, benchmarks: {}, start: '2024-12-31', rebalance: 'none', amount: 1000, amountCurrency: 'USD', currency: 'USD' })!;
    expect(r.value[0]).toBeCloseTo(1000);
    expect(r.value.at(-1)).toBeCloseTo(500 + 500 * 1.5);
    expect(r.contributions[0].gain).toBeCloseTo(250);
    expect(r.cashEndWeight).toBeCloseTo(500 / 1250);
  });

  it('shows the pound moving when viewed in pounds', () => {
    const r = backtest({ positions: [{ id: '1', ticker: 'A', weight: 1 }], series: { A: flat(100) }, fx, benchmarks: {}, start: '2024-12-31', rebalance: 'none', amount: 18_000, amountCurrency: 'GBP', currency: 'GBP' })!;
    expect(r.value[0]).toBeCloseTo(18_000);
    expect(r.value.at(-1)).toBeCloseTo(20_000); // the dollar asset is flat; the pound weakened 18 → 20 (an exaggerated rate, for the arithmetic)
    expect(r.contributions[0].gain).toBeCloseTo(2000);
  });

  it('rebalances on the first trading day of a new year', () => {
    const a: Series = { dates: days, v: [100, 100, 100, 100, 200, 200] };
    const b = flat(100);
    const none = backtest({ positions: [{ id: '1', ticker: 'A', weight: 0.5 }, { id: '2', ticker: 'B', weight: 0.5 }], series: { A: a, B: b }, fx, benchmarks: {}, start: '2024-12-31', rebalance: 'none', amount: 1000, amountCurrency: 'USD', currency: 'USD' })!;
    const yearly = backtest({ positions: [{ id: '1', ticker: 'A', weight: 0.5 }, { id: '2', ticker: 'B', weight: 0.5 }], series: { A: a, B: b }, fx, benchmarks: {}, start: '2024-12-31', rebalance: 'yearly', amount: 1000, amountCurrency: 'USD', currency: 'USD' })!;
    // Rebalanced on 2 Jan 2026 (A doubled during 2025): weights reset to 50/50.
    expect(none.contributions[0].endWeight).toBeCloseTo(1000 / 1500);
    expect(yearly.contributions[0].endWeight).toBeCloseTo(0.5);
    expect(yearly.value.at(-1)).toBeCloseTo(1500);
  });

  it('holds cash until a position lists, then buys it', () => {
    const late: Series = { dates: days.slice(3), v: [10, 10, 20] };
    const r = backtest({ positions: [{ id: '1', ticker: 'L', weight: 0.5 }], series: { L: late }, fx, benchmarks: { B: flat(1) }, start: '2024-12-31', rebalance: 'none', amount: 1000, amountCurrency: 'USD', currency: 'USD' })!;
    expect(r.late).toEqual([{ ticker: 'L', date: '2025-04-01' }]);
    expect(r.value.at(-1)).toBeCloseTo(1500);
  });

  it('measures the worst drop from a peak', () => {
    const s = stats(['a', 'b', 'c', 'd'], [100, 120, 90, 130]);
    expect(s.worstDrop).toBeCloseTo(-0.25);
    expect(s.worstDropFrom).toBe('b');
    expect(s.worstDropTo).toBe('c');
  });

  it('forward-fills series onto the calendar', () => {
    expect(align({ dates: ['2025-01-02', '2025-01-05'], v: [1, 2] }, ['2025-01-01', '2025-01-03', '2025-01-05'])).toEqual([null, 1, 2]);
  });

  it('reinvests dividends on the ex-date', () => {
    const r = withDividends([{ date: '2025-01-01', close: 100 }, { date: '2025-01-02', close: 99 }], new Map([['2025-01-02', 1]]));
    expect(r.v[1]).toBeCloseTo(100);
  });
});

describe('sketches', () => {
  it('round-trips with the plan and flags problems', () => {
    const s = blankSketch();
    s.positions = [
      { id: 'a', ticker: 'MSFT', name: 'Microsoft', group: 'core', weight: 0.12 },
      { id: 'b', ticker: 'VT', name: 'Vanguard Total World ETF', group: 'core', weight: 0.5 },
      { id: 'c', ticker: 'NVDA', name: 'NVIDIA', group: 'active', weight: 0.45 },
    ];
    const checks = sketchChecks(s, 0.1).map((c) => c.text).join(' ');
    expect(checks).toMatch(/107\.0%/);
    expect(checks).toMatch(/MSFT is 12\.0%/);
    expect(checks).not.toMatch(/VT is/); // funds are exempt from the single-company limit
    const plan = planFromSketch({ ...s, positions: s.positions.slice(0, 2), amount: 1000, amountCurrency: 'USD' }, DEFAULT_PORTFOLIO, 18);
    expect(plan.totalSize).toBe(18_000);
    expect(plan.targets).toEqual({ core: 0.62, active: 0, asymmetric: 0, cash: 0.38 });
    expect(plan.holdings.find((h) => h.ticker === 'VT')?.kind).toBe('etf');
    const back = sketchFromPlan(plan);
    expect(back.positions.map((p) => [p.ticker, Math.round(p.weight * 100)])).toEqual([['MSFT', 12], ['VT', 50]]);
  });
});
