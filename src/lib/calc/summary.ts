import type { SensitivityGrid } from './dcf';

/** The central 3×3 of the sensitivity grid: ±1pt WACC, ±0.5pt terminal growth. */
export function dcfRange(g: SensitivityGrid | null): { lo: number; hi: number } | null {
  if (!g) return null;
  const cells = g.perShare.slice(1, 4).flatMap((row) => row.slice(1, 4)).filter((x): x is number => x !== null);
  return cells.length ? { lo: Math.min(...cells), hi: Math.max(...cells) } : null;
}
