import { describe, expect, it } from 'vitest';
import { buildWacc, growthPath, impliedInitialGrowth, runDcf, sensitivity } from '@/lib/calc/dcf';
import { annualisedReturn, projectScenario } from '@/lib/calc/returns';
import { workingEps, type Adjustment } from '@/lib/calc/earnings';

describe('DCF arithmetic', () => {
  it('fades growth linearly from the initial to the terminal rate', () => {
    expect(growthPath(0.1, 0.02, 5)).toEqual([0.1, 0.08, 0.06, 0.04, 0.02].map((x) => expect.closeTo(x, 12)));
    expect(growthPath(0.1, 0.02, 1)).toEqual([0.02]);
  });

  it('matches a hand-calculated two-year model', () => {
    // Base 100, growth path [10%, 2%], WACC 10%, terminal 2%, net debt 50, 10 shares.
    // Y1 CF 110, PV 100. Y2 CF 112.2, PV 92.7273. TV = 112.2×1.02/0.08 = 1430.55, PV 1182.2727.
    const r = runDcf({ baseCashFlow: 100, initialGrowth: 0.1, terminalGrowth: 0.02, wacc: 0.1, years: 2, netDebt: 50, shares: 10 });
    if (!r.ok) throw new Error(r.reason);
    expect(r.rows[0].cashFlow).toBeCloseTo(110, 9);
    expect(r.rows[0].presentValue).toBeCloseTo(100, 9);
    expect(r.rows[1].cashFlow).toBeCloseTo(112.2, 9);
    expect(r.rows[1].presentValue).toBeCloseTo(112.2 / 1.21, 9);
    expect(r.terminalValue).toBeCloseTo((112.2 * 1.02) / 0.08, 9);
    expect(r.pvTerminal).toBeCloseTo((112.2 * 1.02) / 0.08 / 1.21, 9);
    const ev = 100 + 112.2 / 1.21 + (112.2 * 1.02) / 0.08 / 1.21;
    expect(r.modelledEnterpriseValue).toBeCloseTo(ev, 9);
    expect(r.modelledEquityValue).toBeCloseTo(ev - 50, 9);
    expect(r.perShare).toBeCloseTo((ev - 50) / 10, 9);
  });

  it('treats net cash (negative net debt) as adding to equity value', () => {
    const a = runDcf({ baseCashFlow: 100, initialGrowth: 0.05, terminalGrowth: 0.02, wacc: 0.09, years: 5, netDebt: 0, shares: 1 });
    const b = runDcf({ baseCashFlow: 100, initialGrowth: 0.05, terminalGrowth: 0.02, wacc: 0.09, years: 5, netDebt: -200, shares: 1 });
    if (!a.ok || !b.ok) throw new Error('unexpected');
    expect(b.perShare - a.perShare).toBeCloseTo(200, 9);
    expect(b.modelledEnterpriseValue).toBeCloseTo(a.modelledEnterpriseValue, 9);
  });

  it('refuses rather than producing a number when inputs are invalid', () => {
    const base = { baseCashFlow: 100, initialGrowth: 0.05, terminalGrowth: 0.03, wacc: 0.09, years: 10, netDebt: 0, shares: 1 };
    expect(runDcf({ ...base, wacc: 0.03 }).ok).toBe(false);
    expect(runDcf({ ...base, baseCashFlow: -5 }).ok).toBe(false);
    expect(runDcf({ ...base, shares: 0 }).ok).toBe(false);
    const r = runDcf({ ...base, baseCashFlow: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/zero or negative/);
  });

  it('reverse DCF recovers the growth rate that produced a price', () => {
    const inputs = { baseCashFlow: 70e9, terminalGrowth: 0.025, wacc: 0.09, years: 10, netDebt: -36e9, shares: 7.45e9 };
    for (const g of [-0.05, 0.02, 0.08, 0.2, 0.35]) {
      const r = runDcf({ ...inputs, initialGrowth: g });
      if (!r.ok) throw new Error(r.reason);
      const back = impliedInitialGrowth(r.perShare, inputs);
      if (!back.ok) throw new Error(back.reason);
      expect(back.growth).toBeCloseTo(g, 6);
    }
  });

  it('reverse DCF reports an unsolvable price instead of clamping', () => {
    const r = impliedInitialGrowth(1e9, { baseCashFlow: 1, terminalGrowth: 0.02, wacc: 0.09, years: 10, netDebt: 0, shares: 1 });
    expect(r.ok).toBe(false);
  });

  it('sensitivity centre cell equals the point estimate, and cells respond in the right direction', () => {
    const i = { baseCashFlow: 100, initialGrowth: 0.06, terminalGrowth: 0.025, wacc: 0.09, years: 10, netDebt: 0, shares: 1 };
    const g = sensitivity(i);
    const point = runDcf(i);
    if (!point.ok) throw new Error('unexpected');
    expect(g.perShare[2][2]).toBeCloseTo(point.perShare, 9);
    // Higher WACC → lower value; higher terminal growth → higher value.
    expect(g.perShare[3][2]!).toBeLessThan(g.perShare[2][2]!);
    expect(g.perShare[2][3]!).toBeGreaterThan(g.perShare[2][2]!);
  });

  it('builds WACC at market-value weights with after-tax debt cost', () => {
    const w = buildWacc({ costOfEquity: 0.1, preTaxCostOfDebt: 0.05, taxRate: 0.2, marketCap: 800, debt: 200 });
    if (!w.ok) throw new Error(w.reason);
    expect(w.wacc).toBeCloseTo(0.8 * 0.1 + 0.2 * 0.04, 12);
    expect(buildWacc({ costOfEquity: 0.1, preTaxCostOfDebt: 0.05, taxRate: 0.2, marketCap: NaN, debt: 200 }).ok).toBe(false);
  });
});

describe('Scenario returns', () => {
  it('annualised return with no dividends is the compound growth of price', () => {
    // 10 × 1.1^5 = 16.1051; at 10× that is 161.051; paying 100 → 10% a year.
    const s = projectScenario({ startMetric: 10, growth: 0.1, exitMultiple: 10, payoutRatio: 0, years: 5 });
    if (!s.ok) throw new Error(s.reason);
    expect(s.exitPrice).toBeCloseTo(161.051, 9);
    const r = annualisedReturn(100, s);
    if (!r.ok) throw new Error(r.reason);
    expect(r.irr).toBeCloseTo(0.1, 9);
  });

  it('includes dividends in the return', () => {
    // Flat EPS 10, 50% payout, exit at 10× → price 100 back after 5 years, 5 a year in dividends: 5% yield.
    const s = projectScenario({ startMetric: 10, growth: 0, exitMultiple: 10, payoutRatio: 0.5, years: 5 });
    if (!s.ok) throw new Error(s.reason);
    expect(s.totalDividends).toBeCloseTo(25, 9);
    const r = annualisedReturn(100, s);
    if (!r.ok) throw new Error(r.reason);
    expect(r.irr).toBeCloseTo(0.05, 9);
  });

  it('entry price changes the return but not the exit', () => {
    const s = projectScenario({ startMetric: 10, growth: 0.05, exitMultiple: 15, payoutRatio: 0.2, years: 5 });
    if (!s.ok) throw new Error(s.reason);
    const high = annualisedReturn(200, s);
    const low = annualisedReturn(150, s);
    if (!high.ok || !low.ok) throw new Error('unexpected');
    expect(low.irr).toBeGreaterThan(high.irr);
  });

  it('pays no dividend out of a loss and values a loss-making exit at zero', () => {
    const s = projectScenario({ startMetric: -2, growth: 0.1, exitMultiple: 20, payoutRatio: 0.5, years: 5 });
    if (!s.ok) throw new Error(s.reason);
    expect(s.totalDividends).toBe(0);
    expect(s.exitPrice).toBe(0);
    const r = annualisedReturn(50, s);
    if (!r.ok) throw new Error(r.reason);
    expect(r.irr).toBe(-1);
  });
});

describe('Working EPS', () => {
  const adj = (status: Adjustment['status'], preTaxAmount: number): Adjustment => ({
    id: status + preTaxAmount, label: 'x', preTaxAmount, taxRate: 0.2, rationale: '', status, origin: 'filings', period: 'FY',
  });
  it('applies only accepted adjustments, after tax, per diluted share', () => {
    const w = workingEps(5, [adj('accepted', 100), adj('proposed', 1000), adj('rejected', 1000)], 10);
    expect(w.adjustmentEffect).toBeCloseTo(8, 12); // 100 × 0.8 / 10
    expect(w.workingEps).toBeCloseTo(13, 12);
    expect(w.pendingCount).toBe(1);
    expect(w.appliedCount).toBe(1);
  });
});
