// Playground sketches: paper portfolios we can build, back-test and share before any money moves.
// Client- and server-safe.

import { z } from 'zod';
import type { Holding, PortfolioSettings, Sleeve } from './assessment';

export const REBALANCE = ['none', 'quarterly', 'yearly'] as const;
export type Rebalance = (typeof REBALANCE)[number];

export const SketchGroupSchema = z.object({
  id: z.string().min(1).max(40),
  label: z.string().min(1).max(60),
  /** Which IPS sleeve the group counts towards when the sketch becomes the plan. */
  sleeve: z.enum(['core', 'active', 'asymmetric']),
  /** Optional target share of the portfolio for the group, checked against what's in it. */
  target: z.number().min(0).max(1).nullable(),
});

export const SketchPositionSchema = z.object({
  id: z.string().min(1).max(40),
  ticker: z.string().min(1).max(24),
  name: z.string().max(200),
  group: z.string().min(1).max(40),
  /** Share of the whole portfolio, 0–1. Whatever isn't allocated is cash. */
  weight: z.number().min(0).max(1),
});

export const SketchDataSchema = z.object({
  name: z.string().min(1).max(80),
  note: z.string().max(2000).default(''),
  amount: z.number().positive().max(1e12),
  amountCurrency: z.enum(['GBP', 'USD']),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rebalance: z.enum(REBALANCE),
  groups: z.array(SketchGroupSchema).min(1).max(12),
  positions: z.array(SketchPositionSchema).max(80),
});

export type SketchGroup = z.infer<typeof SketchGroupSchema>;
export type SketchPosition = z.infer<typeof SketchPositionSchema>;
export type SketchData = z.infer<typeof SketchDataSchema>;
export type Visibility = 'private' | 'shared';

export interface Sketch {
  id: string;
  owner: string;
  visibility: Visibility;
  version: number;
  data: SketchData;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Three years back from today, on the 1st of the month: long enough to include a bad patch. */
export function defaultStart(now = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear() - 3, now.getUTCMonth(), 1)).toISOString().slice(0, 10);
}

export function blankSketch(name = 'Untitled sketch'): SketchData {
  return {
    name,
    note: '',
    amount: 10_000,
    amountCurrency: 'GBP',
    start: defaultStart(),
    rebalance: 'yearly',
    groups: [
      { id: 'core', label: 'Core', sleeve: 'core', target: null },
      { id: 'active', label: 'Active', sleeve: 'active', target: null },
    ],
    positions: [],
  };
}

const SLEEVE_LABEL: Record<Sleeve, string> = { core: 'Core', active: 'Active', asymmetric: 'Asymmetric' };

/** A sketch built from the plan on this page: its sleeves, targets and planned holdings. */
export function sketchFromPlan(p: PortfolioSettings): SketchData {
  const sleeves: Sleeve[] = ['core', 'active', 'asymmetric'];
  const total = p.totalSize > 0 ? p.totalSize : p.holdings.reduce((a, h) => a + h.value, 0);
  return {
    ...blankSketch('From the plan'),
    amount: p.totalSize > 0 ? p.totalSize : 10_000_000,
    amountCurrency: p.baseCurrency === 'USD' ? 'USD' : 'GBP',
    groups: sleeves.map((s) => ({ id: s, label: SLEEVE_LABEL[s], sleeve: s, target: p.targets[s] ?? null })),
    positions: p.holdings
      .filter((h) => h.sleeve !== 'cash' && h.kind !== 'cash' && h.ticker.trim())
      .map((h) => ({ id: uid(), ticker: h.ticker.trim().toUpperCase(), name: h.name || h.ticker, group: h.sleeve as Sleeve, weight: total > 0 ? Math.min(1, h.value / total) : 0 })),
  };
}

/**
 * The plan rebuilt from a sketch: holdings, size and sleeve targets come from the sketch;
 * everything else (members, limits, stress test, notes on holdings kept) stays as it was.
 * `perUsd` is today's pounds per dollar, used only when the sketch and plan currencies differ.
 */
export function planFromSketch(s: SketchData, p: PortfolioSettings, perUsd: number | null): PortfolioSettings {
  const base = p.baseCurrency;
  const convert = (v: number) => (s.amountCurrency === base ? v : base === 'GBP' && s.amountCurrency === 'USD' && perUsd ? v * perUsd : base === 'USD' && s.amountCurrency === 'GBP' && perUsd ? v / perUsd : v);
  const total = convert(s.amount);
  const sleeveOf = (g: string) => s.groups.find((x) => x.id === g)?.sleeve ?? 'active';
  const old = new Map(p.holdings.map((h) => [h.ticker.toUpperCase(), h]));
  const holdings: Holding[] = s.positions
    .filter((x) => x.weight > 0)
    .map((x) => {
      const prev = old.get(x.ticker.toUpperCase());
      return {
        id: prev?.id ?? uid(),
        name: x.name || x.ticker,
        ticker: x.ticker,
        kind: prev?.kind ?? (/\b(ETF|fund|trust|index)\b/i.test(x.name) ? 'etf' : 'direct'),
        sleeve: sleeveOf(x.group),
        value: Math.round(total * x.weight),
        sector: prev?.sector ?? '',
        lookThrough: prev?.lookThrough ?? {},
        note: prev?.note ?? `From the "${s.name}" sketch.`,
      };
    });
  const sum = (sl: Sleeve) => s.positions.filter((x) => sleeveOf(x.group) === sl).reduce((a, x) => a + x.weight, 0);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const core = round(sum('core'));
  const active = round(sum('active'));
  const asymmetric = round(sum('asymmetric'));
  const cash = round(Math.max(0, 1 - core - active - asymmetric));
  return { ...p, totalSize: Math.round(total), targets: { core, active, asymmetric, cash }, holdings };
}

/** Problems worth flagging while sketching: over 100%, IPS single-position limit, group targets. */
export function sketchChecks(s: SketchData, maxPositionPct: number | null): { tone: 'bad' | 'caution'; text: string }[] {
  const out: { tone: 'bad' | 'caution'; text: string }[] = [];
  const total = s.positions.reduce((a, x) => a + x.weight, 0);
  const pc = (n: number) => `${(n * 100).toFixed(1)}%`;
  if (total > 1.0005) out.push({ tone: 'bad', text: `Positions add up to ${pc(total)}, more than the whole portfolio. Trim ${pc(total - 1)} somewhere.` });
  if (maxPositionPct !== null)
    for (const x of s.positions)
      if (x.weight > maxPositionPct + 1e-9 && !/\b(ETF|fund|index)\b/i.test(x.name)) out.push({ tone: 'caution', text: `${x.ticker} is ${pc(x.weight)}, over the IPS ${pc(maxPositionPct)} single-company limit.` });
  for (const g of s.groups) {
    if (g.target === null) continue;
    const got = s.positions.filter((x) => x.group === g.id).reduce((a, x) => a + x.weight, 0);
    if (Math.abs(got - g.target) > 0.0205) out.push({ tone: 'caution', text: `${g.label} is ${pc(got)} against a ${pc(g.target)} target.` });
  }
  const tickers = s.positions.map((x) => x.ticker);
  for (const t of new Set(tickers.filter((t, i) => tickers.indexOf(t) !== i))) out.push({ tone: 'caution', text: `${t} appears more than once.` });
  return out;
}
