import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { canTransferWatchlists, exportWatchlist, importWatchlist } from '@/lib/server/watchlist-transfer';
import { MAX_ITEMS, parseTransfer } from '@/lib/watchlist-transfer';

// Export a watchlist (all of it or chosen companies) as text, or import one.
// Only for users allowed by canTransferWatchlists; anyone else gets a plain 404.

const notFound = () => NextResponse.json({ error: 'Not found.' }, { status: 404 });

export const GET = handler(async (req, user) => {
  if (!canTransferWatchlists(user)) return notFound();
  const u = new URL(req.url);
  const id = u.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400 });
  const tickers = (u.searchParams.get('tickers') ?? '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, MAX_ITEMS);
  const file = await exportWatchlist(id, { tickers, notes: u.searchParams.get('notes') !== '0', tags: u.searchParams.get('tags') !== '0' });
  if (!file) return NextResponse.json({ error: 'That watchlist no longer exists.' }, { status: 404 });
  return NextResponse.json(file);
});

const Body = z.object({
  text: z.string().max(2_000_000),
  /** Only these tickers from the text; all of them when left out. */
  tickers: z.array(z.string().max(20)).max(MAX_ITEMS).optional(),
  target: z.union([z.object({ id: z.string().uuid() }), z.object({ name: z.string().trim().min(1).max(60) })]),
  notes: z.boolean().default(true),
  tags: z.boolean().default(true),
});

export const POST = handler(async (req, user) => {
  if (!canTransferWatchlists(user)) return notFound();
  const p = Body.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid import.' }, { status: 400 });
  const parsed = parseTransfer(p.data.text);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const want = p.data.tickers ? new Set(p.data.tickers.map((t) => t.toUpperCase())) : null;
  const items = want ? parsed.items.filter((i) => want.has(i.ticker)) : parsed.items;
  if (!items.length) return NextResponse.json({ error: 'Pick at least one company to import.' }, { status: 400 });
  const r = await importWatchlist(p.data.target, { tagDefs: parsed.tagDefs, items }, { notes: p.data.notes, tags: p.data.tags }, user);
  return NextResponse.json(r);
});
