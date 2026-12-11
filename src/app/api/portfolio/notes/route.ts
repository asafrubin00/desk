import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { saveNotes } from '@/lib/server/books';

const Notes = z.object({
  ticker: z.string().min(1).max(20).regex(/^[A-Z0-9.\-]+$/),
  bucket: z.enum(['core', 'opportunistic']),
  target: z.number().min(0).max(1),
  why: z.string().max(2000),
  trigger: z.string().max(2000),
  watch: z.string().max(2000),
  plan: z.string().max(2000),
});

/** The notes on a holding: why it's owned, when to sell, what to watch. */
export const POST = handler(async (req, user) => {
  const p = Notes.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues.map((i) => i.message).join(' ') }, { status: 400 });
  const { ticker, ...notes } = p.data;
  await saveNotes(ticker, notes, user);
  return NextResponse.json({ ok: true });
});
