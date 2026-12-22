import 'server-only';

// Follow a list from another Desk: paste its list link (address + "#" + code, made in that Desk's
// Export dialog) and this Desk keeps a copy of the list in step with it. The copy matches the
// other list exactly (companies added and removed, tags), so changes made to it here are replaced
// at the next sync. Notes come only if the link shares them; they are added below a company's
// note here, once. Stop following and the copy becomes an ordinary list.
//
// The link's code is kept in this Desk's database (never in code or config) and sent only to that
// address, as a Bearer header. Owner only: canTransferWatchlists, and never in the demo.

import { audit, q } from './db';
import { createWatchlist, listWatchlists, setItemTags, addWatchlistTag, deleteWatchlistTag, recolorWatchlistTag, setWatchlist } from './companies';
import { demoMode } from './demo';
import type { User } from './session';
import { canTransferWatchlists } from './watchlist-transfer';
import { mergeNote, parseTransfer } from '../watchlist-transfer';

const LINK_RE = /^(https:\/\/[a-z0-9.-]+(?::\d+)?\/api\/widget\/list)#([A-Za-z]{2,5}_[A-Za-z0-9_-]{20,64})$/i;
/** How often a followed list is checked, at most. */
export const FOLLOW_EVERY_MS = 10 * 60_000;

export const canFollow = (user: User) => !demoMode() && canTransferWatchlists(user);

export function parseListLink(link: string): { url: string; code: string } | null {
  const m = link.trim().match(LINK_RE);
  return m ? { url: m[1], code: m[2] } : null;
}

export interface Follow {
  watchlistId: string;
  host: string;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export async function listFollows(): Promise<Follow[]> {
  const rows = await q<{ watchlist_id: string; url: string; last_synced_at: string | Date | null; last_error: string | null }>(`SELECT watchlist_id, url, last_synced_at, last_error FROM watchlist_follows`).catch(() => []);
  return rows.map((r) => ({ watchlistId: r.watchlist_id, host: new URL(r.url).host, lastSyncedAt: r.last_synced_at ? new Date(r.last_synced_at).toISOString() : null, lastError: r.last_error }));
}

async function fetchList(url: string, code: string) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${code}` }, signal: AbortSignal.timeout(10_000), cache: 'no-store', redirect: 'error' });
  if (res.status === 404) throw new Error('The link was switched off or the list is gone.');
  if (!res.ok) throw new Error(`The other Desk answered ${res.status}.`);
  const text = await res.text();
  // Only a real export may replace a list: parseTransfer would also read a bare word as a ticker.
  if (!text.trimStart().startsWith('{')) throw new Error('The other Desk didn’t send a watchlist.');
  const parsed = parseTransfer(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed;
}

/** Makes this Desk's copy of the list behind a link, and follows it. Returns the new list's id. */
export async function followList(link: string, user: User): Promise<{ id: string; name: string }> {
  const l = parseListLink(link);
  if (!l) throw new Error('That isn’t a list link. Copy it from Export on the other Desk.');
  const data = await fetchList(l.url, l.code);
  const taken = new Set((await listWatchlists()).map((w) => w.name.toLowerCase()));
  let name = (data.name ?? 'Followed list').trim().slice(0, 60) || 'Followed list';
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${(data.name ?? 'Followed list').slice(0, 55)} (${i})`;
  const id = await createWatchlist(name, user);
  await q(`INSERT INTO watchlist_follows (watchlist_id, url, code, created_by) VALUES ($1, $2, $3, $4)`, [id, l.url, l.code, user.email]);
  await applyList(id, data, user);
  await q(`UPDATE watchlist_follows SET last_synced_at = now(), last_tried_at = now() WHERE watchlist_id = $1`, [id]);
  await audit(user.email, 'watchlist.follow', null, { id, host: new URL(l.url).host });
  return { id, name };
}

type Parsed = Extract<ReturnType<typeof parseTransfer>, { ok: true }>;

/** Makes the list match: same companies in the same order, same tags; notes added once. */
async function applyList(id: string, data: Parsed, user: User) {
  const tickers = data.items.map((i) => i.ticker);
  if (tickers.length) {
    for (const it of data.items) await q(`INSERT INTO companies (ticker, name, added_by) VALUES ($1, $2, $3) ON CONFLICT (ticker) DO NOTHING`, [it.ticker, it.name ?? it.ticker, user.email]);
    if (data.items.some((i) => i.note)) {
      const notes = new Map((await q<{ ticker: string; note: string }>(`SELECT ticker, note FROM companies WHERE ticker = ANY($1)`, [tickers])).map((r) => [r.ticker, r.note]));
      for (const it of data.items) {
        if (!it.note) continue;
        const cur = notes.get(it.ticker) ?? '';
        const next = mergeNote(cur, it.note);
        if (next !== cur) await q(`UPDATE companies SET note = $2 WHERE ticker = $1`, [it.ticker, next]);
      }
    }
  }
  await setWatchlist(id, { tickers });
  const list = (await listWatchlists()).find((w) => w.id === id)!;
  const want = new Map(data.tagDefs.map((d) => [d.name, d.color]));
  for (const it of data.items) for (const t of it.tags ?? []) if (!want.has(t)) want.set(t, ((want.size % 8) + 1));
  for (const d of list.tagDefs) if (!want.has(d.name)) await deleteWatchlistTag(id, d.name);
  for (const [name, color] of want) {
    const have = list.tagDefs.find((d) => d.name === name);
    if (!have) await addWatchlistTag(id, name, color, user);
    else if (have.color !== color && data.tagDefs.some((d) => d.name === name)) await recolorWatchlistTag(id, name, color);
  }
  for (const t of new Set([...Object.keys(list.tags), ...tickers])) {
    const next = data.items.find((i) => i.ticker === t)?.tags ?? [];
    const cur = list.tags[t] ?? [];
    if (next.join('\n') !== cur.join('\n')) await setItemTags(id, t, next);
  }
}

/** Brings one followed list up to date. Errors are kept on the follow, not thrown. */
export async function syncFollow(id: string): Promise<boolean> {
  const row = (await q<{ url: string; code: string; created_by: string }>(`SELECT url, code, created_by FROM watchlist_follows WHERE watchlist_id = $1`, [id]))[0];
  if (!row) return false;
  await q(`UPDATE watchlist_follows SET last_tried_at = now() WHERE watchlist_id = $1`, [id]);
  try {
    if (!(await listWatchlists()).some((w) => w.id === id)) {
      await q(`DELETE FROM watchlist_follows WHERE watchlist_id = $1`, [id]);
      return false;
    }
    await applyList(id, await fetchList(row.url, row.code), { email: row.created_by, name: row.created_by });
    await q(`UPDATE watchlist_follows SET last_synced_at = now(), last_error = NULL WHERE watchlist_id = $1`, [id]);
    return true;
  } catch (e) {
    await q(`UPDATE watchlist_follows SET last_error = $2 WHERE watchlist_id = $1`, [id, (e as Error).message.slice(0, 200)]).catch(() => {});
    return false;
  }
}

/** Syncs every followed list not checked in the last FOLLOW_EVERY_MS, waiting at most `waitMs`. */
export async function syncDueFollows(waitMs = 4000): Promise<void> {
  if (demoMode()) return;
  const due = await q<{ watchlist_id: string }>(
    `SELECT watchlist_id FROM watchlist_follows WHERE last_tried_at IS NULL OR last_tried_at < now() - make_interval(secs => $1)`,
    [FOLLOW_EVERY_MS / 1000],
  ).catch(() => []);
  if (!due.length) return;
  const all = Promise.all(due.map((d) => syncFollow(d.watchlist_id)));
  await Promise.race([all, new Promise((r) => setTimeout(r, waitMs))]);
}

/** Stops following: the list stays, as an ordinary list. */
export async function unfollow(id: string, user: User): Promise<void> {
  await q(`DELETE FROM watchlist_follows WHERE watchlist_id = $1`, [id]);
  await audit(user.email, 'watchlist.unfollow', null, { id });
}
