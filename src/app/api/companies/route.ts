import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { addCompany, companyTable, removeCompany, updateCompany } from '@/lib/server/companies';

const TICKER = z.string().min(1).max(20).regex(/^[A-Za-z0-9.\-^]+$/);

export const GET = handler(async () => NextResponse.json(await companyTable()));

export const POST = handler(async (req, user) => {
  const p = z.object({ ticker: TICKER, name: z.string().max(120).optional() }).safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Choose a company from the list.' }, { status: 400 });
  try {
    return NextResponse.json(await addCompany(p.data.ticker, user, p.data.name));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 404 });
  }
});

export const PATCH = handler(async (req, user) => {
  const p = z
    .object({
      ticker: TICKER,
      note: z.string().max(2000).optional(),
      earningsOverride: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      name: z.string().min(1).max(120).optional(),
    })
    .safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid change.' }, { status: 400 });
  const { ticker, ...patch } = p.data;
  await updateCompany(ticker, patch, user);
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (req, user) => {
  const t = new URL(req.url).searchParams.get('ticker');
  if (!t) return NextResponse.json({ error: 'Missing ticker.' }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, removed: await removeCompany(t, user) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});
