import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { canFollow, followList, syncFollow, unfollow } from '@/lib/server/watchlist-follow';

// Follow a list from another Desk (POST a list link), sync one now (PATCH) or stop (DELETE).
// Owner only (see canFollow); anyone else, and the demo, get a plain 404.

const notFound = () => NextResponse.json({ error: 'Not found.' }, { status: 404 });

export const POST = handler(async (req, user) => {
  if (!canFollow(user)) return notFound();
  const p = z.object({ link: z.string().trim().min(1).max(400) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Paste a list link.' }, { status: 400 });
  try {
    return NextResponse.json(await followList(p.data.link, user));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});

export const PATCH = handler(async (req, user) => {
  if (!canFollow(user)) return notFound();
  const p = z.object({ id: z.string().min(1).max(80) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  return NextResponse.json({ ok: await syncFollow(p.data.id) });
});

export const DELETE = handler(async (req, user) => {
  if (!canFollow(user)) return notFound();
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400 });
  await unfollow(id, user);
  return NextResponse.json({ ok: true });
});
