import 'server-only';

// Storage.
//
// One small Postgres schema. Locally it runs on PGlite (Postgres compiled to WASM,
// stored under .data/) so the tool works with no accounts or services; in a hosted
// deployment DATABASE_URL points at a Postgres such as Neon's free tier. Both speak
// the same SQL.
//
// Saved assessment versions, sign-offs and the audit log are append-only. That is
// enforced by triggers in the database, not just by the application, so a later edit
// cannot silently rewrite the reasoning recorded at the time of a decision.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
interface Driver {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs one statement with `schema` first on the search path (the demo's per-visitor sandboxes). */
  queryIn<T = Row>(schema: string, text: string, params?: unknown[]): Promise<T[]>;
  /** Runs statements together in one transaction. */
  batch(statements: string[]): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cache (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  fetched_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS demo_sandboxes (
  id          text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);
CREATE TABLE IF NOT EXISTS assessments (
  id              text PRIMARY KEY,
  ticker          text NOT NULL,
  company         text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      text NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      text NOT NULL,
  draft           jsonb NOT NULL,
  draft_revision  integer NOT NULL DEFAULT 1,
  archived        boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS assessment_versions (
  id              text PRIMARY KEY,
  assessment_id   text NOT NULL REFERENCES assessments(id),
  version_no      integer NOT NULL,
  saved_at        timestamptz NOT NULL DEFAULT now(),
  saved_by        text NOT NULL,
  note            text,
  decision        text,
  snapshot        jsonb NOT NULL,
  UNIQUE (assessment_id, version_no)
);
CREATE TABLE IF NOT EXISTS signoffs (
  id           text PRIMARY KEY,
  version_id   text NOT NULL REFERENCES assessment_versions(id),
  member       text NOT NULL,
  email        text NOT NULL,
  stance       text NOT NULL CHECK (stance IN ('agree', 'disagree', 'abstain')),
  comment      text,
  recorded_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_log (
  id             text PRIMARY KEY,
  at             timestamptz NOT NULL DEFAULT now(),
  actor          text NOT NULL,
  action         text NOT NULL,
  assessment_id  text,
  detail         jsonb
);
CREATE TABLE IF NOT EXISTS ledger (
  id          text PRIMARY KEY,
  book        text NOT NULL,
  date        date NOT NULL,
  account     text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('deposit','withdrawal','buy','sell','dividend','interest','fee','split')),
  ticker      text,
  qty         double precision,
  price       double precision,
  currency    text,
  amount      double precision NOT NULL,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text NOT NULL,
  deleted_at  timestamptz,
  deleted_by  text
);
CREATE INDEX IF NOT EXISTS ledger_book ON ledger (book, date);
ALTER TABLE ledger ADD COLUMN IF NOT EXISTS ext_id text;
-- Repair listing symbols stored as BA..GB by an early version of the annual-report upload (should be BA.-GB).
UPDATE assessments SET ticker = replace(ticker, '..', '.-') WHERE ticker LIKE '%..%';
CREATE UNIQUE INDEX IF NOT EXISTS ledger_ext ON ledger (book, ext_id) WHERE ext_id IS NOT NULL AND deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS companies (
  ticker            text PRIMARY KEY,
  name              text NOT NULL,
  note              text NOT NULL DEFAULT '',
  earnings_override date,
  added_at          timestamptz NOT NULL DEFAULT now(),
  added_by          text NOT NULL
);
CREATE TABLE IF NOT EXISTS watchlists (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  tickers     jsonb NOT NULL DEFAULT '[]',
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  text NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  key          text PRIMARY KEY,
  book         text NOT NULL,
  kind         text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL,
  detail       jsonb NOT NULL DEFAULT '[]',
  href         text,
  first_seen   timestamptz NOT NULL DEFAULT now(),
  last_seen    timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz
);
CREATE TABLE IF NOT EXISTS company_hidden (
  ticker      text PRIMARY KEY,
  hidden_at   timestamptz NOT NULL DEFAULT now(),
  hidden_by   text NOT NULL
);
CREATE TABLE IF NOT EXISTS company_aliases (
  alias       text PRIMARY KEY,
  ticker      text NOT NULL,
  merged_at   timestamptz NOT NULL DEFAULT now(),
  merged_by   text NOT NULL
);
CREATE TABLE IF NOT EXISTS watchlist_slugs (
  slug          text PRIMARY KEY,
  watchlist_id  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS plans (
  ticker      text PRIMARY KEY,
  plan        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text NOT NULL
);
CREATE TABLE IF NOT EXISTS sketches (
  id          text PRIMARY KEY,
  owner       text NOT NULL,
  visibility  text NOT NULL DEFAULT 'private',
  data        jsonb NOT NULL,
  version     integer NOT NULL DEFAULT 1,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text NOT NULL,
  deleted_at  timestamptz
);
CREATE TABLE IF NOT EXISTS user_prefs (
  email       text NOT NULL,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, key)
);
CREATE TABLE IF NOT EXISTS watchlist_tags (
  watchlist_id  text NOT NULL,
  name          text NOT NULL,
  color         integer NOT NULL DEFAULT 1,
  position      integer NOT NULL DEFAULT 0,
  created_by    text NOT NULL,
  PRIMARY KEY (watchlist_id, name)
);
CREATE TABLE IF NOT EXISTS watchlist_item_tags (
  watchlist_id  text NOT NULL,
  ticker        text NOT NULL,
  name          text NOT NULL,
  PRIMARY KEY (watchlist_id, ticker, name)
);
CREATE TABLE IF NOT EXISTS watchlist_follows (
  watchlist_id    text PRIMARY KEY,
  url             text NOT NULL,
  code            text NOT NULL,
  created_by      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_synced_at  timestamptz,
  last_tried_at   timestamptz,
  last_error      text
);
CREATE TABLE IF NOT EXISTS widget_tokens (
  id            text PRIMARY KEY,
  token_hash    text NOT NULL UNIQUE,
  label         text NOT NULL,
  created_by    text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
ALTER TABLE widget_tokens ADD COLUMN IF NOT EXISTS scopes text NOT NULL DEFAULT 'read';
CREATE TABLE IF NOT EXISTS price_alerts (
  id               text PRIMARY KEY,
  ticker           text NOT NULL,
  direction        text NOT NULL CHECK (direction IN ('above', 'below')),
  target           double precision NOT NULL CHECK (target > 0),
  note             text,
  created_by       text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  triggered_at     timestamptz,
  triggered_price  double precision,
  last_checked_at  timestamptz,
  last_price       double precision,
  currency         text,
  last_error       text,
  deleted_at       timestamptz
);
CREATE TABLE IF NOT EXISTS push_devices (
  endpoint    text PRIMARY KEY,
  email       text NOT NULL,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  label       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_ok_at  timestamptz
);
CREATE INDEX IF NOT EXISTS price_alerts_watching ON price_alerts (ticker) WHERE triggered_at IS NULL AND deleted_at IS NULL;
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not permitted', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS versions_append_only ON assessment_versions;
CREATE TRIGGER versions_append_only BEFORE UPDATE OR DELETE ON assessment_versions
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
DROP TRIGGER IF EXISTS signoffs_append_only ON signoffs;
CREATE TRIGGER signoffs_append_only BEFORE UPDATE OR DELETE ON signoffs
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
DROP TRIGGER IF EXISTS audit_append_only ON audit_log;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
`;

const g = globalThis as unknown as { __deskDb?: Promise<Driver> };
const ident = (s: string) => `"${s.replace(/"/g, '')}"`;

async function open(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    const driver: Driver = {
      query: async (text, params = []) => (await sql.query(text, params)) as never,
      queryIn: async (schema, text, params = []) =>
        (await sql.transaction([sql.query(`SET LOCAL search_path TO ${ident(schema)}, public`), sql.query(text, params)]))[1] as never,
      batch: async (statements) => {
        await sql.transaction(statements.map((st) => sql.query(st)));
      },
    };
    for (const stmt of splitSchema(SCHEMA)) await driver.query(stmt);
    return driver;
  }
  if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_LOCAL_DB) {
    throw new Error('DATABASE_URL is not set. A hosted deployment needs a Postgres database; see README.');
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), '.data', 'pglite');
  await mkdir(path.dirname(dir), { recursive: true });
  const db = new PGlite(dir);
  await db.exec(SCHEMA);
  return {
    query: async (text, params = []) => (await db.query(text, params)).rows as never,
    queryIn: (schema, text, params = []) =>
      db.transaction(async (tx) => {
        await tx.exec(`SET LOCAL search_path TO ${ident(schema)}, public`);
        return (await tx.query(text, params)).rows as never;
      }),
    batch: async (statements) => {
      await db.transaction(async (tx) => {
        for (const st of statements) await tx.exec(st);
      });
    },
  };
}

// Neon's HTTP driver runs one statement per call; the function body contains
// semicolons, so split on statement boundaries outside dollar-quoted blocks.
function splitSchema(sql: string): string[] {
  const out: string[] = [];
  let buf = '';
  let inDollar = false;
  for (const line of sql.split('\n')) {
    if (line.includes('$$')) inDollar = (line.match(/\$\$/g)!.length % 2 === 1) !== inDollar;
    buf += line + '\n';
    if (!inDollar && line.trim().endsWith(';')) {
      out.push(buf.trim());
      buf = '';
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

export function db(): Promise<Driver> {
  if (!g.__deskDb) g.__deskDb = open().catch((e) => { g.__deskDb = undefined; throw e; });
  return g.__deskDb;
}

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const d = await db();
  if (process.env.DEMO_MODE === '1') {
    const sb = await sandboxFor(d, text);
    if (sb) return d.queryIn<T>(sb, text, params);
  }
  return d.query<T>(text, params);
}

// ---------------- the demo's sandboxes ----------------
//
// In the public demo every visitor sees the same made-up portfolio (the tables in the public
// schema). The first time a visitor changes anything, they get their own copy of those tables in
// a schema of their own, named in a cookie, and from then on every query of theirs runs there.
// So one visitor's edits are never seen by another. Copies are dropped after a day.

export const SANDBOX_COOKIE = 'desk_sandbox';
const SANDBOX_HOURS = 24;
const SHARED = new Set(['cache', 'demo_sandboxes']);
const known = new Map<string, number>(); // sandbox id -> when we last confirmed it exists

export class DemoBusy extends Error {}

/** The table a statement changes, if it changes one. */
export function writeTarget(text: string): string | null {
  const m = text.match(/^\s*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z0-9_]*)/i);
  return m ? m[1].toLowerCase() : null;
}

async function sandboxFor(d: Driver, text: string): Promise<string | null> {
  let jar: Awaited<ReturnType<typeof import('next/headers').cookies>>;
  try {
    jar = await (await import('next/headers')).cookies();
  } catch {
    return null; // not in a request (start-up, scheduled jobs)
  }
  const id = jar.get(SANDBOX_COOKIE)?.value;
  if (id && /^[a-f0-9]{16}$/.test(id) && (await sandboxExists(d, id))) return `sb_${id}`;
  const target = writeTarget(text);
  if (!target || SHARED.has(target)) return null;
  // This visitor's first change: give them their own copy. Only where a cookie can be set
  // (a route handler or server action); writes made while drawing a page are the Desk's own
  // bookkeeping and go to the shared tables.
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    jar.set(SANDBOX_COOKIE, fresh, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SANDBOX_HOURS * 3600 });
  } catch {
    return null;
  }
  await createSandbox(d, fresh);
  return `sb_${fresh}`;
}

async function sandboxExists(d: Driver, id: string): Promise<boolean> {
  if (Date.now() - (known.get(id) ?? 0) < 60_000) return true;
  const rows = await d.query(`SELECT 1 FROM demo_sandboxes WHERE id = $1 AND created_at > now() - make_interval(hours => $2)`, [id, SANDBOX_HOURS]);
  if (rows.length) known.set(id, Date.now());
  else known.delete(id);
  return rows.length > 0;
}

async function createSandbox(d: Driver, id: string) {
  await d.query(`CREATE TABLE IF NOT EXISTS demo_sandboxes (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())`);
  // Tidy up: drop a few copies that have expired.
  const old = await d.query<{ id: string }>(`SELECT id FROM demo_sandboxes WHERE created_at < now() - make_interval(hours => $1) LIMIT 10`, [SANDBOX_HOURS]);
  for (const o of old) {
    await d.batch([`DROP SCHEMA IF EXISTS ${ident(`sb_${o.id}`)} CASCADE`, `DELETE FROM demo_sandboxes WHERE id = '${o.id.replace(/[^a-f0-9]/g, '')}'`]).catch(() => {});
  }
  const live = Number((await d.query<{ n: string | number }>(`SELECT count(*) AS n FROM demo_sandboxes`))[0].n);
  if (live >= Number(process.env.DEMO_MAX_SANDBOXES ?? 300)) throw new DemoBusy('The demo is busy right now, so changes can’t be saved. Try again later.');
  const tables = (await d.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  )).map((r) => r.table_name).filter((t) => !SHARED.has(t));
  const schema = ident(`sb_${id}`);
  await d.batch([
    `CREATE SCHEMA ${schema}`,
    ...tables.flatMap((t) => [`CREATE TABLE ${schema}.${ident(t)} (LIKE public.${ident(t)} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING INDEXES)`, `INSERT INTO ${schema}.${ident(t)} SELECT * FROM public.${ident(t)}`]),
    `INSERT INTO demo_sandboxes (id) VALUES ('${id}')`,
  ]);
  known.set(id, Date.now());
}

// Saved market data is also kept in this server's memory, so a page load doesn't make a
// database round trip for every price and rating. A copy is trusted while it's fresh, or
// for a minute after we read it (so a page can read everything in one go, see cachePrefetch);
// after that we read the database again, since another server may have refreshed it.
const MEMORY_PREFIXES = ['mkt:', 'analyst:', 'tvf:', 'hq:', 'nasdaq:summary:', 'nasdaq:pe:', 'nasdaq:screener:', 'fx:', 'fxh:', 'trh:', 'cal:'];
const MEMORY_MAX = 4000;
const TRUST_MS = 60_000;
const memory = new Map<string, { value: unknown; at: number; read: number }>();
const absent = new Map<string, number>(); // keys the database didn't have, and when we looked
const remembers = (key: string) => MEMORY_PREFIXES.some((p) => key.startsWith(p));
function remember(key: string, value: unknown, at: number) {
  if (!remembers(key)) return;
  absent.delete(key);
  memory.delete(key);
  memory.set(key, { value, at, read: Date.now() });
  if (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value!);
}
const trusted = (key: string) => {
  const m = memory.get(key);
  return (m && Date.now() - m.read < TRUST_MS) || Date.now() - (absent.get(key) ?? 0) < TRUST_MS;
};

export async function cacheGet<T>(key: string, maxAgeMs: number): Promise<{ value: T; fetchedAt: string; fresh: boolean } | null> {
  const m = memory.get(key);
  // A copy, so a caller changing what it got can't change it for the next page.
  if (m && (Date.now() - m.at < maxAgeMs || Date.now() - m.read < TRUST_MS))
    return { value: structuredClone(m.value) as T, fetchedAt: new Date(m.at).toISOString(), fresh: Date.now() - m.at < maxAgeMs };
  if (!m && Date.now() - (absent.get(key) ?? 0) < TRUST_MS) return null;
  const rows = await q<{ value: T; fetched_at: string | Date }>('SELECT value, fetched_at FROM cache WHERE key = $1', [key]);
  if (!rows[0]) return null;
  const fetchedAt = new Date(rows[0].fetched_at).toISOString();
  remember(key, structuredClone(rows[0].value), Date.parse(fetchedAt));
  return { value: rows[0].value, fetchedAt, fresh: Date.now() - Date.parse(fetchedAt) < maxAgeMs };
}

/** Reads many saved entries in a few queries instead of one each, ready for cacheGet. */
export async function cachePrefetch(keys: string[]): Promise<void> {
  const want = [...new Set(keys)].filter((k) => remembers(k) && !trusted(k));
  const chunks: string[][] = [];
  for (let i = 0; i < want.length; i += 150) chunks.push(want.slice(i, i + 150));
  await Promise.all(
    chunks.map(async (chunk) => {
      const rows = await q<{ key: string; value: unknown; fetched_at: string | Date }>('SELECT key, value, fetched_at FROM cache WHERE key = ANY($1)', [chunk]);
      const found = new Set<string>();
      for (const r of rows) {
        found.add(r.key);
        remember(r.key, r.value, new Date(r.fetched_at).getTime());
      }
      if (absent.size > 10_000) absent.clear();
      for (const k of chunk) if (!found.has(k)) absent.set(k, Date.now());
    }),
  ).catch(() => {}); // just a head start: cacheGet still reads anything missed
}

export async function cacheSet(key: string, value: unknown) {
  if (remembers(key)) remember(key, JSON.parse(JSON.stringify(value ?? null)), Date.now());
  await q(
    `INSERT INTO cache (key, value, fetched_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, fetched_at = now()`,
    [key, JSON.stringify(value)],
  );
}

export async function audit(actor: string, action: string, assessmentId: string | null, detail: unknown = null) {
  await q('INSERT INTO audit_log (id, actor, action, assessment_id, detail) VALUES ($1, $2, $3, $4, $5)', [
    crypto.randomUUID(),
    actor,
    action,
    assessmentId,
    detail === null ? null : JSON.stringify(detail),
  ]);
}
