import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { getPortfolio, savePortfolio } from '@/lib/server/assessments';
import { getFx } from '@/lib/server/market';
import { getSketch } from '@/lib/server/sketches';
import { audit } from '@/lib/server/db';
import { planFromSketch } from '@/lib/sketch';

type Ctx = { params: Promise<{ id: string }> };

/** Make a sketch the plan: its holdings, size and sleeve targets replace the plan's. Returns the old plan for Undo. */
export const POST = handler<Ctx>(async (_req, user, { params }) => {
  const s = await getSketch((await params).id, user);
  if (!s) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const previous = await getPortfolio();
  const fx = await getFx('GBP');
  const next = planFromSketch(s.data, previous, fx.perUsd);
  await savePortfolio(next, user);
  await audit(user.email, 'sketch.promote', null, { id: s.id, name: s.data.name, holdings: next.holdings.length });
  return NextResponse.json({ previous, plan: next });
});
