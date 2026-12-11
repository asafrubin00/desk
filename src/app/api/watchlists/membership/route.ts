import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { createWatchlist, listWatchlists, setWatchlistMember } from '@/lib/server/companies';
import { canonTicker } from '@/lib/ticker';

// Puts one company on a watchlist (an existing one, or a new one by name) or takes it off.
// Returns every list with whether the company is on it.

const Body = z.union([
  z.object({ ticker: z.string().trim().min(1).max(20), id: z.string().uuid(), on: z.boolean() }),
  z.object({ ticker: z.string().trim().min(1).max(20), name: z.string().trim().min(1).max(60) }),
]);

export const POST = handler(async (req, user) => {
  const p = Body.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid change.' }, { status: 400 });
  const ticker = canonTicker(p.data.ticker);
  let message: string;
  if ('name' in p.data) {
    const name = p.data.name;
    const existing = (await listWatchlists()).find((w) => w.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      const added = await setWatchlistMember(existing.id, ticker, true, user);
      message = added ? `There was already a list called “${existing.name}”; added it there.` : `Already on “${existing.name}”.`;
    } else {
      const id = await createWatchlist(name, user);
      await setWatchlistMember(id, ticker, true, user);
      message = `Created “${name}” and added it.`;
    }
  } else {
    const list = (await listWatchlists()).find((w) => w.id === (p.data as { id: string }).id);
    if (!list) return NextResponse.json({ error: 'That watchlist no longer exists.' }, { status: 404 });
    const changed = await setWatchlistMember(list.id, ticker, p.data.on, user);
    message = p.data.on ? (changed ? `Added to “${list.name}”.` : `Already on “${list.name}”.`) : changed ? `Removed from “${list.name}”.` : `Not on “${list.name}”.`;
  }
  const lists = (await listWatchlists()).map((w) => ({ id: w.id, name: w.name, has: w.tickers.includes(ticker) }));
  return NextResponse.json({ lists, message });
});
