import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { createWatchlist, deleteWatchlist, listWatchlists, setWatchlist } from '@/lib/server/companies';

export const GET = handler(async () => NextResponse.json(await listWatchlists()));

export const POST = handler(async (req, user) => {
  const p = z.object({ name: z.string().trim().min(1).max(60) }).safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Give the watchlist a name.' }, { status: 400 });
  return NextResponse.json({ id: await createWatchlist(p.data.name, user) });
});

export const PATCH = handler(async (req) => {
  const p = z
    .object({ id: z.string().uuid(), name: z.string().trim().min(1).max(60).optional(), tickers: z.array(z.string().max(20)).max(300).optional() })
    .safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid change.' }, { status: 400 });
  await setWatchlist(p.data.id, p.data);
  return NextResponse.json({ ok: true });
});

export const DELETE = handler(async (req) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400 });
  await deleteWatchlist(id);
  return NextResponse.json({ ok: true });
});
