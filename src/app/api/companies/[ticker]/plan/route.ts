import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { normTicker } from '@/lib/server/assessments';
import { deletePlan, getPlan, savePlan } from '@/lib/server/plans';

type Ctx = { params: Promise<{ ticker: string }> };
const tickerOf = async (ctx: Ctx) => normTicker(decodeURIComponent((await ctx.params).ticker));
const ok = (t: string) => /^[A-Z0-9][A-Z0-9.\-]{0,13}$/.test(t);

const Body = z.object({
  lookFor: z.array(z.string().max(300)).max(12),
  rules: z.array(z.object({ action: z.string().max(40), when: z.string().max(600) })).max(10),
  note: z.string().max(1000),
});

export const GET = handler<Ctx>(async (_req, _user, ctx) => {
  const t = await tickerOf(ctx);
  if (!ok(t)) return NextResponse.json({ error: 'Unknown ticker.' }, { status: 400 });
  return NextResponse.json({ plan: await getPlan(t) });
});

/** Saves the results plan for a company. */
export const PUT = handler<Ctx>(async (req, user, ctx) => {
  const t = await tickerOf(ctx);
  if (!ok(t)) return NextResponse.json({ error: 'Unknown ticker.' }, { status: 400 });
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'The plan could not be read. Reload and try again.' }, { status: 400 });
  if (!p.data.lookFor.some((s) => s.trim()) && !p.data.rules.some((r) => r.when.trim())) return NextResponse.json({ error: 'Add at least one thing to look for or one rule.' }, { status: 400 });
  return NextResponse.json({ plan: await savePlan(t, p.data, user) });
});

/** Removes our saved plan (back to the agreed or starting plan, if any). */
export const DELETE = handler<Ctx>(async (_req, user, ctx) => {
  const t = await tickerOf(ctx);
  if (!ok(t)) return NextResponse.json({ error: 'Unknown ticker.' }, { status: 400 });
  await deletePlan(t, user);
  return NextResponse.json({ plan: await getPlan(t) });
});
