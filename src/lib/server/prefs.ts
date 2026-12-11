import 'server-only';

// Per-person display settings (watchlist columns, density, view). Small JSON values, saved on the Desk so they follow you between devices.

import { q } from './db';

export async function getPrefs(email: string, prefix: string): Promise<Record<string, unknown>> {
  const rows = await q<{ key: string; value: unknown }>('SELECT key, value FROM user_prefs WHERE email = $1 AND key LIKE $2', [email.toLowerCase(), `${prefix}%`]).catch(() => []);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export async function setPref(email: string, key: string, value: unknown): Promise<void> {
  await q(
    `INSERT INTO user_prefs (email, key, value) VALUES ($1, $2, $3)
     ON CONFLICT (email, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [email.toLowerCase(), key, JSON.stringify(value)],
  );
}
