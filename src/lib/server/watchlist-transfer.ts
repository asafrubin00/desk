import 'server-only';

// Server side of watchlist export/import (see lib/watchlist-transfer.ts for the format).

import { audit, q } from './db';
import { addWatchlistTag, createWatchlist, listWatchlists, setItemTags, setWatchlistMember } from './companies';
import { demoMode } from './demo';
import type { User } from './session';
import { buildExport, mergeNote, type TransferFile, type TransferItem } from '../watchlist-transfer';

/**
 * Who sees Export and Import. WATCHLIST_TRANSFER_EMAILS is a comma-separated list of the
 * signed-in emails allowed; when it isn't set, nobody is, and the public demo never allows it.
 * Checked on the server for every request, and the page only draws the buttons for those allowed.
 */
export function canTransferWatchlists(user: User): boolean {
  const raw = process.env.WATCHLIST_TRANSFER_EMAILS?.trim();
  if (!raw || demoMode()) return false;
  const allowed = raw.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(user.email.toLowerCase());
}

/** The export for one list, or null if there's no such list. */
export async function exportWatchlist(id: string, opts: { tickers?: string[]; notes?: boolean; tags?: boolean }): Promise<TransferFile | null> {
  const list = (await listWatchlists()).find((w) => w.id === id);
  if (!list) return null;
  const rows = list.tickers.length ? await q<{ ticker: string; name: string; note: string }>(`SELECT ticker, name, note FROM companies WHERE ticker = ANY($1)`, [list.tickers]) : [];
  return buildExport({ ...list, companies: new Map(rows.map((r) => [r.ticker, { name: r.name, note: r.note }])) }, opts);
}

export interface ImportResult {
  id: string;
  name: string;
  created: boolean;
  added: number;
  already: number;
  notes: number;
  tagged: number;
}

/**
 * Adds the companies to a list: an existing one by id, or a new one by name (an existing list
 * of the same name is used rather than making a second). Nothing is removed. Notes are added
 * below any note the company already has; tags join the company's tags on that list.
 */
export async function importWatchlist(
  target: { id: string } | { name: string },
  data: { tagDefs: { name: string; color: number }[]; items: TransferItem[] },
  opts: { notes: boolean; tags: boolean },
  user: User,
): Promise<ImportResult> {
  const lists = await listWatchlists();
  let list = 'id' in target ? lists.find((w) => w.id === target.id) : lists.find((w) => w.name.toLowerCase() === target.name.toLowerCase());
  let created = false;
  if (!list) {
    if ('id' in target) throw new Error('That watchlist no longer exists.');
    const id = await createWatchlist(target.name, user);
    list = (await listWatchlists()).find((w) => w.id === id)!;
    created = true;
  }
  const res: ImportResult = { id: list.id, name: list.name, created, added: 0, already: 0, notes: 0, tagged: 0 };

  // Tag definitions first, keeping the colours they had, in their order.
  if (opts.tags) {
    const used = new Set(data.items.flatMap((i) => i.tags ?? []));
    const defs = [...data.tagDefs.filter((d) => used.has(d.name)), ...[...used].filter((n) => !data.tagDefs.some((d) => d.name === n)).map((name, i) => ({ name, color: ((list!.tagDefs.length + i) % 8) + 1 }))];
    for (const d of defs) if (!list.tagDefs.some((x) => x.name === d.name)) await addWatchlistTag(list.id, d.name, d.color, user);
  }

  const known = new Map(
    (await q<{ ticker: string; note: string }>(`SELECT ticker, note FROM companies WHERE ticker = ANY($1)`, [data.items.map((i) => i.ticker)])).map((r) => [r.ticker, r.note]),
  );
  for (const it of data.items) {
    if (await setWatchlistMember(list.id, it.ticker, true, user)) res.added++;
    else res.already++;
    // A name from the export saves a lookup; it doesn't replace a name we already have.
    if (it.name && !known.has(it.ticker)) {
      await q(`INSERT INTO companies (ticker, name, added_by) VALUES ($1, $2, $3) ON CONFLICT (ticker) DO NOTHING`, [it.ticker, it.name, user.email]);
      known.set(it.ticker, '');
    }
    if (opts.notes && it.note) {
      const cur = known.get(it.ticker) ?? '';
      const next = mergeNote(cur, it.note);
      if (next !== cur) {
        await q(`INSERT INTO companies (ticker, name, added_by) VALUES ($1, $1, $2) ON CONFLICT (ticker) DO NOTHING`, [it.ticker, user.email]);
        await q(`UPDATE companies SET note = $2 WHERE ticker = $1`, [it.ticker, next]);
        known.set(it.ticker, next);
        res.notes++;
      }
    }
    if (opts.tags && it.tags?.length) {
      const cur = list.tags[it.ticker] ?? [];
      const next = [...new Set([...cur, ...it.tags])];
      if (next.length !== cur.length) {
        await setItemTags(list.id, it.ticker, next);
        res.tagged++;
      }
    }
  }
  await audit(user.email, 'watchlist.import', null, { id: list.id, created, added: res.added, notes: res.notes, tagged: res.tagged });
  return res;
}
