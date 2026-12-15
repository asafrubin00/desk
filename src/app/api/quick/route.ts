import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { quickAdd, quickLists, quickSearch } from '@/lib/server/quick-add';

// The same quick add as the phone's, for the signed-in Desk (the Chrome bookmark on a Mac).

export const GET = handler(async (req, user) => {
  const u = new URL(req.url);
  if (u.searchParams.get('op') === 'search') return NextResponse.json(await quickSearch((u.searchParams.get('q') ?? '').slice(0, 2000)));
  return NextResponse.json(await quickLists(user.email));
});

// An existing list (watchlistId) or a new one by name (newList).
const Body = z
  .object({ ticker: z.string().trim().min(1).max(20), watchlistId: z.string().min(1).max(80).nullish(), newList: z.string().trim().min(1).max(60).nullish(), tag: z.string().trim().max(30).nullish() })
  .refine((b) => !!b.watchlistId !== !!b.newList);

export const POST = handler(async (req, user) => {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try {
    return NextResponse.json(await quickAdd(user.email, p.data));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});
