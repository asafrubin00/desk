import { NextResponse } from 'next/server';
import { z } from 'zod';
import { isAllowed } from '@/auth';
import { quickAdd, quickLists, quickSearch } from '@/lib/server/quick-add';
import { checkWidgetToken } from '@/lib/server/widget';

// Quick add to watchlist from the phone. Authenticated by a personal access code with the
// "watchlists" scope ("Bearer dsk_…"), not a sign-in session. It can search, list watchlists
// and add; it can't remove anything.
export const dynamic = 'force-dynamic';

const who = (req: Request) => checkWidgetToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? null, isAllowed, 'watchlists');
const denied = () => NextResponse.json({ error: 'This access code can’t add to watchlists. Create a quick-add script on the Desk’s Phone widget page.' }, { status: 401 });
const hits = new Map<string, number[]>();
function limited(email: string) {
  const now = Date.now();
  const recent = (hits.get(email) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(email, recent);
  return recent.length > 60;
}

export async function GET(req: Request) {
  const email = await who(req);
  if (!email) return denied();
  if (limited(email)) return NextResponse.json({ error: 'Too many requests; try again in a minute.' }, { status: 429 });
  const u = new URL(req.url);
  try {
    if (u.searchParams.get('op') === 'search') return NextResponse.json(await quickSearch((u.searchParams.get('q') ?? '').slice(0, 2000)));
    return NextResponse.json(await quickLists(email));
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: 'Could not reach the Desk’s data just now.' }, { status: 502 });
  }
}

// An existing list (watchlistId) or a new one by name (newList), as in /api/quick.
const Body = z
  .object({ ticker: z.string().trim().min(1).max(20), watchlistId: z.string().min(1).max(80).nullish(), newList: z.string().trim().min(1).max(60).nullish(), tag: z.string().trim().max(30).nullish() })
  .refine((b) => !!b.watchlistId !== !!b.newList);

export async function POST(req: Request) {
  const email = await who(req);
  if (!email) return denied();
  if (limited(email)) return NextResponse.json({ error: 'Too many requests; try again in a minute.' }, { status: 429 });
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try {
    return NextResponse.json(await quickAdd(email, p.data));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
