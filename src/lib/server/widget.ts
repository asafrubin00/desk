import 'server-only';

// Phone widget: personal access codes and the data feed they unlock.
//
// A code is a long random string shown once when created; only its SHA-256 hash is
// stored. Every code opens the read-only performance feed. A code made for quick-add also
// has the "watchlists" scope: it can search companies, list watchlists and add to them
// (never remove or delete). Codes can be switched off from the widget page.

import { createHash, randomBytes } from 'node:crypto';
import { line, type WidgetData } from '../widget';
import { bookDashboard } from './books';
import { audit, cacheGet, cacheSet, q } from './db';
import type { User } from './session';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export interface WidgetToken {
  id: string;
  label: string;
  created_by: string;
  created_at: string;
  last_used_at: string | null;
  scopes: string;
}

export type Scope = 'read' | 'watchlists';

export async function createWidgetToken(label: string, user: User, scopes: Scope[] = ['read']): Promise<string> {
  const token = `dsk_${randomBytes(24).toString('base64url')}`;
  const id = crypto.randomUUID();
  const sc = [...new Set(['read', ...scopes])].join(',');
  await q(`INSERT INTO widget_tokens (id, token_hash, label, created_by, scopes) VALUES ($1, $2, $3, $4, $5)`, [id, hash(token), label, user.email, sc]);
  await audit(user.email, 'widget.code.create', null, { id, label, scopes: sc });
  return token;
}

export async function listWidgetTokens(email: string): Promise<WidgetToken[]> {
  const rows = await q<WidgetToken & { created_at: string | Date; last_used_at: string | Date | null }>(
    `SELECT id, label, created_by, created_at, last_used_at, scopes FROM widget_tokens WHERE created_by = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
    [email],
  );
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString(), last_used_at: r.last_used_at ? new Date(r.last_used_at).toISOString() : null }));
}

export async function revokeWidgetToken(id: string, user: User) {
  await q(`UPDATE widget_tokens SET revoked_at = now() WHERE id = $1 AND created_by = $2 AND revoked_at IS NULL`, [id, user.email]);
  await audit(user.email, 'widget.code.revoke', null, { id });
}

/** The owner's email if the code is valid, still on the sign-in list, and has the scope asked for; null otherwise. */
export async function checkWidgetToken(token: string | null, isAllowed: (email: string) => boolean, need: Scope = 'read'): Promise<string | null> {
  if (!token || !/^dsk_[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const rows = await q<{ id: string; created_by: string; scopes: string }>(`SELECT id, created_by, scopes FROM widget_tokens WHERE token_hash = $1 AND revoked_at IS NULL`, [hash(token)]);
  const row = rows[0];
  if (!row || !isAllowed(row.created_by) || !(row.scopes ?? 'read').split(',').includes(need)) return null;
  await q(`UPDATE widget_tokens SET last_used_at = now() WHERE id = $1`, [row.id]).catch(() => {});
  return row.created_by;
}

/** Returns of the portfolio and the S&P 500 since the first trade. Cached for 15 minutes. */
export async function widgetData(origin: string): Promise<WidgetData> {
  const key = 'widget:performance:v1';
  const hit = await cacheGet<WidgetData>(key, 15 * 60_000).catch(() => null);
  if (hit?.fresh) return hit.value;
  const book = await bookDashboard();
  const start = book.startDate ?? new Date().toISOString().slice(0, 10);
  const path = book.chart.map((p) => ({ date: p.date, ret: p.portfolio }));
  const spPath = book.chart.filter((p) => p.sp500 !== null).map((p) => ({ date: p.date, ret: p.sp500! }));
  const data: WidgetData = {
    asOf: new Date().toISOString(),
    start,
    startLabel: new Date(`${start}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(start.slice(0, 4) === new Date().toISOString().slice(0, 4) ? {} : { year: 'numeric' }), timeZone: 'UTC' }),
    lines: [
      line('portfolio', 'Portfolio', '#2f7a6b', path, start),
      line('sp500', 'S&P 500', '#958f80', spPath, start),
    ].filter((l) => l.points.length > 1),
    link: `${origin}/portfolio`,
  };
  await cacheSet(key, data).catch(() => {});
  return data;
}
