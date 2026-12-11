import 'server-only';

// Alert history. Alerts are worked out fresh from the numbers on every page load
// (lib/books/attention.ts); this keeps a record of each one: when it first appeared,
// when it was last seen and when it cleared. Keys are stable (e.g. "main:drop:MELI",
// "main:results:JPM:2026-10-14"), so a recurring alert updates its own row.

import type { AttentionItem } from '../books/attention';
import { q } from './db';

export interface AlertRecord {
  key: string;
  book: string;
  kind: AttentionItem['kind'];
  title: string;
  body: string;
  detail: string[];
  href: string | null;
  first_seen: string;
  last_seen: string;
  resolved_at: string | null;
}

/** Records the current alerts for a book and marks any that have gone away as cleared. Never throws. */
export async function syncAlerts(book: AttentionItem['book'], items: AttentionItem[]): Promise<void> {
  try {
    const rows = items.filter((i) => i.book === book).map((i) => ({
      key: i.key, book: i.book, kind: i.kind, title: i.logTitle ?? i.title, body: i.body, detail: i.detail ?? [], href: i.href ?? null,
    }));
    if (rows.length)
      await q(
        `INSERT INTO alerts (key, book, kind, title, body, detail, href)
         SELECT x.key, x.book, x.kind, x.title, x.body, x.detail, x.href
           FROM jsonb_to_recordset($1::jsonb) AS x(key text, book text, kind text, title text, body text, detail jsonb, href text)
         ON CONFLICT (key) DO UPDATE SET
           kind = EXCLUDED.kind, title = EXCLUDED.title, body = EXCLUDED.body, detail = EXCLUDED.detail,
           href = EXCLUDED.href, last_seen = now(), resolved_at = NULL`,
        [JSON.stringify(rows)],
      );
    await q(
      `UPDATE alerts SET resolved_at = now()
        WHERE book = $1 AND resolved_at IS NULL AND NOT (key = ANY($2::text[]))`,
      [book, rows.map((r) => r.key)],
    );
  } catch (e) {
    console.error('Could not record alert history', e);
  }
}

export async function listAlerts(): Promise<AlertRecord[]> {
  const rows = await q<AlertRecord & { first_seen: string | Date; last_seen: string | Date; resolved_at: string | Date | null }>(
    `SELECT key, book, kind, title, body, detail, href, first_seen, last_seen, resolved_at
       FROM alerts ORDER BY (resolved_at IS NULL) DESC, last_seen DESC`,
  );
  const iso = (d: string | Date) => new Date(d).toISOString();
  return rows.map((r) => ({
    ...r,
    detail: Array.isArray(r.detail) ? r.detail : [],
    first_seen: iso(r.first_seen),
    last_seen: iso(r.last_seen),
    resolved_at: r.resolved_at ? iso(r.resolved_at) : null,
  }));
}
