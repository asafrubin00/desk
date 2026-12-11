import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { addWatchlistTag, deleteWatchlistTag, listWatchlists, recolorWatchlistTag, renameWatchlistTag, setItemTags } from '@/lib/server/companies';
import { audit } from '@/lib/server/db';
import { canonTicker } from '@/lib/ticker';

// A watchlist's own tags ("Very interesting", "Somewhat interesting"...) and which companies carry them.

const Name = z.string().trim().min(1).max(30);
const Body = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), id: z.string(), name: Name, color: z.number().int().min(1).max(8).default(1) }),
  z.object({ op: z.literal('set'), id: z.string(), ticker: z.string().trim().min(1).max(20), tags: z.array(Name).max(12) }),
  z.object({ op: z.literal('rename'), id: z.string(), from: Name, to: Name }),
  z.object({ op: z.literal('color'), id: z.string(), name: Name, color: z.number().int().min(1).max(8) }),
  z.object({ op: z.literal('delete'), id: z.string(), name: Name }),
]);

export const POST = handler(async (req, user) => {
  const p = Body.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid change.' }, { status: 400 });
  const b = p.data;
  const list = (await listWatchlists()).find((w) => w.id === b.id);
  if (!list) return NextResponse.json({ error: 'That watchlist no longer exists.' }, { status: 404 });
  if (b.op === 'create') await addWatchlistTag(b.id, b.name, b.color, user);
  if (b.op === 'set') {
    for (const t of b.tags) if (!list.tagDefs.some((d) => d.name === t)) await addWatchlistTag(b.id, t, (list.tagDefs.length % 8) + 1, user);
    await setItemTags(b.id, canonTicker(b.ticker), b.tags);
  }
  if (b.op === 'rename') await renameWatchlistTag(b.id, b.from, b.to);
  if (b.op === 'color') await recolorWatchlistTag(b.id, b.name, b.color);
  if (b.op === 'delete') await deleteWatchlistTag(b.id, b.name);
  await audit(user.email, `watchlist.tag.${b.op}`, null, { ...b });
  const fresh = (await listWatchlists()).find((w) => w.id === b.id)!;
  return NextResponse.json({ tagDefs: fresh.tagDefs, tags: fresh.tags });
});
