import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { mergeCompanies } from '@/lib/server/companies';

const T = z.string().min(1).max(20).regex(/^[A-Za-z0-9.\-^&]+$/);

/** Folds `drop` into `keep` on the Companies list. */
export const POST = handler(async (req, user) => {
  const p = z.object({ keep: T, drop: T }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Pick the two companies to merge.' }, { status: 400 });
  try {
    await mergeCompanies(p.data.keep, p.data.drop, user);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});
