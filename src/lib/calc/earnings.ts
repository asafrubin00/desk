// Normalised earnings: reported EPS plus explicitly accepted adjustments.
//
// An adjustment has three states. `proposed` adjustments are shown with their effect
// but never applied; only `accepted` ones change working EPS. The code proposes an
// adjustment only for an item that is present in the filings and is not recurring -
// something that appears in most recent years is a cost of doing business, and
// removing it would flatter earnings.

export type AdjustmentStatus = 'proposed' | 'accepted' | 'rejected';

export interface Adjustment {
  id: string;
  label: string;
  /** Pre-tax amount in reporting currency. Positive adds back a charge; negative removes a gain. */
  preTaxAmount: number;
  /** Tax rate applied to the adjustment, as a decimal. */
  taxRate: number;
  rationale: string;
  status: AdjustmentStatus;
  /** Who proposed it: code (from filings) or a person. */
  origin: 'filings' | 'analyst';
  /** Period the item relates to, e.g. "FY2025" or "TTM to 2026-06-30". */
  period: string;
  sourceUrl?: string;
  sourceLabel?: string;
}

export function adjustmentPerShare(a: Adjustment, dilutedShares: number): number {
  if (!(dilutedShares > 0)) return NaN;
  return (a.preTaxAmount * (1 - a.taxRate)) / dilutedShares;
}

export function workingEps(reportedEps: number, adjustments: Adjustment[], dilutedShares: number) {
  const applied = adjustments.filter((a) => a.status === 'accepted');
  const effect = applied.reduce((t, a) => t + adjustmentPerShare(a, dilutedShares), 0);
  return {
    reportedEps,
    adjustmentEffect: effect,
    workingEps: reportedEps + effect,
    appliedCount: applied.length,
    pendingCount: adjustments.filter((a) => a.status === 'proposed').length,
  };
}

/** How many of the last `window` years an item was non-zero. */
export function recurrence(valuesByYear: (number | null | undefined)[], window = 5): { present: number; of: number } {
  const recent = valuesByYear.slice(-window);
  return { present: recent.filter((v) => v !== null && v !== undefined && Math.abs(v) > 0).length, of: recent.length };
}
