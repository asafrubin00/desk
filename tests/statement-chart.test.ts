import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { chartFromFacts } from '@/lib/server/statement-chart';
import type { CompanyFacts } from '@/lib/server/xbrl';

const load = (t: string) => JSON.parse(readFileSync(`tests/fixtures/${t}.facts.json`, 'utf8')) as CompanyFacts;

describe('statements chart', () => {
  for (const t of ['AAPL', 'MSFT', 'COST', 'JPM', 'BRK', 'RIVN', 'TSM', 'ASML', 'SHEL', 'NVO']) {
    it(`${t}: years in order, balance sheet adds up`, () => {
      const c = chartFromFacts(load(t));
      expect(c.annual.length).toBeGreaterThan(3);
      const ends = c.annual.map((p) => p.end);
      expect([...ends].sort()).toEqual(ends);
      for (const p of c.annual.slice(-5)) {
        expect(p.v.revenue ?? p.v.netIncome).not.toBeNull();
        const { totalAssets: a, totalLiabilities: l, totalEquity: e } = p.v;
        if (a !== null && l !== null && e !== null) expect(Math.abs(a! - l! - e!) / a!).toBeLessThan(0.08);
      }
    });
  }

  it('AAPL: quarters, with the fourth quarter adding up to the year', () => {
    const c = chartFromFacts(load('AAPL'));
    expect(c.quarterly.length).toBeGreaterThan(20);
    const fy = c.annual.at(-1)!;
    const qs = c.quarterly.filter((q) => q.end > c.annual.at(-2)!.end && q.end <= fy.end);
    expect(qs).toHaveLength(4);
    const sum = qs.reduce((t, q) => t + (q.v.revenue ?? 0), 0);
    expect(sum).toBeCloseTo(fy.v.revenue!, -3);
    expect(fy.v.capex!).toBeLessThan(0);
    expect(fy.v.fcf).toBeCloseTo(fy.v.ocf! + fy.v.capex!, 0);
  });

  it('foreign filers: own currency, no quarters', () => {
    const asml = chartFromFacts(load('ASML'));
    expect(asml.currency).toBe('EUR');
    expect(asml.quarterly).toHaveLength(0);
    expect(asml.quarterlyNote).toMatch(/once a year/);
    expect(chartFromFacts(load('TSM')).currency).toBe('TWD');
  });
});

describe('statements chart: special cases', () => {
  it('JPM: quarterly revenue from net interest income plus non-interest income', () => {
    const c = chartFromFacts(load('JPM'));
    expect(c.quarterly.slice(-4).every((q) => q.v.revenue !== null)).toBe(true);
    expect(c.annual.at(-1)!.v.revenue).toBeCloseTo(182.4e9, -8);
    expect(c.notes.join(' ')).toMatch(/net interest income/);
  });
  it('SHEL (20-F): annual only, despite some quarterly figures', () => {
    const c = chartFromFacts(load('SHEL'));
    expect(c.quarterly).toHaveLength(0);
  });
});
