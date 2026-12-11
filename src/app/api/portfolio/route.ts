import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { getPortfolio, savePortfolio } from '@/lib/server/assessments';

export const GET = handler(async () => NextResponse.json(await getPortfolio()));

const Portfolio = z.object({
  name: z.string().max(200),
  totalSize: z.number().nonnegative(),
  baseCurrency: z.string().regex(/^[A-Z]{3}$/),
  fxPerUsd: z.number().positive().nullable(),
  fxNote: z.string().max(500),
  targets: z.object({ core: z.number(), active: z.number(), asymmetric: z.number(), cash: z.number() }),
  holdings: z.array(
    z.object({
      id: z.string(), name: z.string().max(200), ticker: z.string().max(20), kind: z.enum(['direct', 'etf', 'cash', 'other']),
      sleeve: z.enum(['core', 'active', 'asymmetric', 'cash']), value: z.number().nonnegative(), sector: z.string().max(100),
      lookThrough: z.record(z.string(), z.number().min(0).max(1)), note: z.string().max(1000),
    }),
  ).max(500),
  members: z.array(z.object({ name: z.string().min(1).max(100), email: z.string().max(200) })).max(20),
  stressDrawdown: z.number().min(0).max(1),
  limits: z
    .object({ maxPositionPct: z.number().gt(0).max(1).nullable(), maxSectorPct: z.number().gt(0).max(1).nullable(), notes: z.string().max(4000) })
    .default({ maxPositionPct: null, maxSectorPct: null, notes: '' }),
});

export const PUT = handler(async (req, user) => {
  const parsed = Portfolio.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid portfolio settings.', detail: parsed.error.message }, { status: 400 });
  const t = parsed.data.targets;
  const sum = t.core + t.active + t.asymmetric + t.cash;
  if (Math.abs(sum - 1) > 0.001) return NextResponse.json({ error: `Sleeve targets add up to ${(sum * 100).toFixed(1)}%, not 100%.` }, { status: 400 });
  await savePortfolio(parsed.data, user);
  return NextResponse.json({ ok: true });
});
