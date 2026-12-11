import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { addEntry, listEntries, removeEntry } from '@/lib/server/books';
import { EntrySchema as Entry } from '@/lib/server/ledger-schema';

export const GET = handler(async () => NextResponse.json(await listEntries()));

export const POST = handler(async (req, user) => {
  const parsed = Entry.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues.map((i) => i.message).join(' ') }, { status: 400 });
  const id = await addEntry({ ...parsed.data, ticker: parsed.data.ticker || null }, user);
  return NextResponse.json({ id });
});

export const DELETE = handler(async (req, user) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing entry.' }, { status: 400 });
  await removeEntry(id, user);
  return NextResponse.json({ ok: true });
});
