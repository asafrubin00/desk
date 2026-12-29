import 'server-only';

// Backups: a complete export of everything we enter (transactions, companies,
// watchlists, settings, assessments, versions, sign-offs, audit log, alert history, price alerts, plans, tags).
// Widget tokens and phone notification addresses are left out on purpose. Prices are not
// included: they are re-fetched from the market.
//
// Two routes out:
//  - download: any signed-in manager, from the Security page
//  - nightly:  Cloud Scheduler calls /api/backup/nightly with a secret token; the file is
//              written to a private Cloud Storage bucket that keeps old versions.

import { q } from './db';

const TABLES = ['ledger', 'companies', 'watchlists', 'settings', 'assessments', 'assessment_versions', 'signoffs', 'audit_log', 'alerts', 'price_alerts',
  'company_hidden', 'company_aliases', 'watchlist_slugs', 'plans', 'watchlist_tags', 'watchlist_item_tags'] as const;
// Personal to one member (private sketches, preferences, list link codes): in the nightly file only, never in the download.
const PERSONAL = ['sketches', 'user_prefs', 'watchlist_follows'] as const;

export async function exportAll({ personal = false } = {}) {
  const out: Record<string, unknown[]> = {};
  for (const t of personal ? [...TABLES, ...PERSONAL] : TABLES) out[t] = await q(`SELECT * FROM ${t}`);
  return { format: 'desk-backup', version: 1, exportedAt: new Date().toISOString(), tables: out };
}

/** Writes the export to Cloud Storage using the service's own Google identity (no keys stored). */
export async function writeToBucket(bucket: string): Promise<{ name: string; bytes: number }> {
  const body = JSON.stringify(await exportAll({ personal: true }));
  const tok = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
    headers: { 'Metadata-Flavor': 'Google' },
    signal: AbortSignal.timeout(5000),
  });
  if (!tok.ok) throw new Error('Not running on Google Cloud: no service identity available.');
  const { access_token } = (await tok.json()) as { access_token: string };
  const name = `backups/${new Date().toISOString().slice(0, 10)}.json`;
  const res = await fetch(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Cloud Storage responded ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { name, bytes: body.length };
}

export async function recentActivity(limit = 60) {
  return q<{ at: string | Date; actor: string; action: string; detail: unknown }>(
    `SELECT at, actor, action, detail FROM audit_log ORDER BY at DESC LIMIT $1`,
    [limit],
  );
}
