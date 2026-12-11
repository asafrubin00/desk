// Discounted cash flow, reverse DCF and sensitivity.
//
// Pure functions: no I/O, no framework, no rounding except where stated. Every
// intermediate the UI shows is returned so the arithmetic can be inspected.
//
// The model discounts an *unlevered* cash flow (cash available to all capital
// providers) at WACC, which produces a MODELLED ENTERPRISE VALUE. Equity value is then
// modelled EV less net debt. Discounting a levered cash flow at WACC and then also
// subtracting debt - what a naive model does with raw OCF − capex - counts interest twice.
// See docs/FORMULAS.md.

export interface DcfInputs {
  /** Year-0 unlevered free cash flow, in reporting currency. */
  baseCashFlow: number;
  /** Growth in year 1, fading linearly to terminalGrowth by the final forecast year. */
  initialGrowth: number;
  terminalGrowth: number;
  /** Weighted average cost of capital, as a decimal. */
  wacc: number;
  years: number;
  /** Debt and debt-like claims less cash and investments. Negative means net cash. */
  netDebt: number;
  shares: number;
}

export interface DcfRow {
  year: number;
  growth: number;
  cashFlow: number;
  discountFactor: number;
  presentValue: number;
}

export interface DcfResult {
  ok: true;
  rows: DcfRow[];
  pvExplicit: number;
  terminalCashFlow: number;
  terminalValue: number;
  pvTerminal: number;
  /** Modelled enterprise value - the output of these assumptions, not a market figure. */
  modelledEnterpriseValue: number;
  modelledEquityValue: number;
  perShare: number;
  terminalShare: number;
}

export interface Unavailable {
  ok: false;
  reason: string;
}

export function growthPath(initial: number, terminal: number, years: number): number[] {
  return Array.from({ length: years }, (_, i) =>
    years === 1 ? terminal : initial + ((terminal - initial) * i) / (years - 1),
  );
}

export function validateDcf(i: DcfInputs): string | null {
  if (!Number.isFinite(i.baseCashFlow)) return 'No starting cash flow is available on the selected basis.';
  if (i.baseCashFlow <= 0)
    return 'The starting cash flow is zero or negative, so a perpetuity-based DCF cannot produce a meaningful value. Use the scenario returns instead, or choose a different cash-flow basis and explain why.';
  if (!(i.shares > 0)) return 'No reliable share count is available.';
  if (!Number.isFinite(i.netDebt)) return 'Net debt could not be established from the filings.';
  if (!(i.wacc > i.terminalGrowth))
    return 'The discount rate must exceed terminal growth; otherwise the terminal value is infinite.';
  if (!(i.years >= 1 && i.years <= 30)) return 'Forecast period must be between 1 and 30 years.';
  return null;
}

export function runDcf(i: DcfInputs): DcfResult | Unavailable {
  const invalid = validateDcf(i);
  if (invalid) return { ok: false, reason: invalid };

  const path = growthPath(i.initialGrowth, i.terminalGrowth, i.years);
  let cf = i.baseCashFlow;
  let pvExplicit = 0;
  const rows: DcfRow[] = path.map((g, idx) => {
    const year = idx + 1;
    cf = cf * (1 + g);
    const discountFactor = 1 / (1 + i.wacc) ** year;
    const presentValue = cf * discountFactor;
    pvExplicit += presentValue;
    return { year, growth: g, cashFlow: cf, discountFactor, presentValue };
  });

  const terminalCashFlow = cf * (1 + i.terminalGrowth);
  const terminalValue = terminalCashFlow / (i.wacc - i.terminalGrowth);
  const pvTerminal = terminalValue / (1 + i.wacc) ** i.years;
  const modelledEnterpriseValue = pvExplicit + pvTerminal;
  const modelledEquityValue = modelledEnterpriseValue - i.netDebt;

  return {
    ok: true,
    rows,
    pvExplicit,
    terminalCashFlow,
    terminalValue,
    pvTerminal,
    modelledEnterpriseValue,
    modelledEquityValue,
    perShare: modelledEquityValue / i.shares,
    terminalShare: pvTerminal / modelledEnterpriseValue,
  };
}

/**
 * Reverse DCF: the initial growth rate that makes the modelled value per share equal
 * a given price, holding every other assumption fixed. Value is monotonic in growth
 * for a positive base cash flow, so bisection is exact to the tolerance.
 */
export function impliedInitialGrowth(
  price: number,
  i: Omit<DcfInputs, 'initialGrowth'>,
): { ok: true; growth: number } | Unavailable {
  if (!(price > 0)) return { ok: false, reason: 'No price to solve against.' };
  const at = (g: number) => {
    const r = runDcf({ ...i, initialGrowth: g });
    return r.ok ? r.perShare : NaN;
  };
  let lo = -0.5;
  let hi = 1.5;
  const vLo = at(lo);
  const vHi = at(hi);
  if (!Number.isFinite(vLo) || !Number.isFinite(vHi)) {
    const r = runDcf({ ...i, initialGrowth: 0 });
    return { ok: false, reason: r.ok ? 'Model could not be evaluated.' : r.reason };
  }
  if (vLo > price)
    return { ok: false, reason: 'The price is below what even −50% initial growth would imply under these assumptions.' };
  if (vHi < price)
    return { ok: false, reason: 'The price implies more than 150% initial growth under these assumptions - outside the solvable range.' };
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < price) lo = mid;
    else hi = mid;
  }
  return { ok: true, growth: (lo + hi) / 2 };
}

export interface SensitivityGrid {
  waccAxis: number[];
  terminalAxis: number[];
  /** perShare[w][t]; null where the cell is undefined (WACC ≤ terminal growth). */
  perShare: (number | null)[][];
}

export function sensitivity(
  i: DcfInputs,
  waccSteps = [-0.02, -0.01, 0, 0.01, 0.02],
  terminalSteps = [-0.01, -0.005, 0, 0.005, 0.01],
): SensitivityGrid {
  const round4 = (n: number) => Math.round(n * 1e4) / 1e4;
  const waccAxis = waccSteps.map((d) => round4(i.wacc + d)).filter((w) => w > 0);
  const terminalAxis = terminalSteps.map((d) => round4(i.terminalGrowth + d));
  const perShare = waccAxis.map((w) =>
    terminalAxis.map((t) => {
      const r = runDcf({ ...i, wacc: w, terminalGrowth: t });
      return r.ok ? r.perShare : null;
    }),
  );
  return { waccAxis, terminalAxis, perShare };
}

/** WACC from its components, at market-value weights. */
export function buildWacc(p: {
  costOfEquity: number;
  preTaxCostOfDebt: number;
  taxRate: number;
  marketCap: number;
  debt: number;
}): { ok: true; wacc: number; equityWeight: number; debtWeight: number; afterTaxCostOfDebt: number } | Unavailable {
  const total = p.marketCap + Math.max(p.debt, 0);
  if (!(total > 0) || !(p.marketCap > 0))
    return { ok: false, reason: 'Market capitalisation is unavailable, so market-value weights cannot be set.' };
  const equityWeight = p.marketCap / total;
  const debtWeight = 1 - equityWeight;
  const afterTaxCostOfDebt = p.preTaxCostOfDebt * (1 - p.taxRate);
  return {
    ok: true,
    wacc: equityWeight * p.costOfEquity + debtWeight * afterTaxCostOfDebt,
    equityWeight,
    debtWeight,
    afterTaxCostOfDebt,
  };
}
