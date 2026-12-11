import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { BENCHMARKS, DEFAULT_BENCHMARKS, perUsdHistory, trHistory } from '@/lib/server/history';

const Body = z.object({ tickers: z.array(z.string().min(1).max(24)).max(80), benchmarks: z.union([z.boolean(), z.array(z.string().max(40)).max(6)]).default(false) });

/** Total-return history (USD, since 2016) for the tickers asked for, plus pounds per dollar and the benchmarks. */
export const POST = handler(async (req) => {
  const p = Body.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const tickers = [...new Set(p.data.tickers.map((t) => t.toUpperCase()))];
  const series = Object.fromEntries(await Promise.all(tickers.map(async (t) => [t, await trHistory(t)] as const)));
  const out: Record<string, unknown> = { series };
  if (p.data.benchmarks) {
    const labels = (p.data.benchmarks === true ? DEFAULT_BENCHMARKS : p.data.benchmarks).filter((l) => BENCHMARKS[l]);
    out.fx = await perUsdHistory('GBP');
    out.benchmarks = Object.fromEntries(await Promise.all(labels.map(async (label) => [label, await trHistory(BENCHMARKS[label])] as const)));
  }
  return NextResponse.json(out);
});
