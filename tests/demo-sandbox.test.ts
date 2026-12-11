import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-demo-'));

// A stand-in for the request's cookies; `settable` is false while a page is being drawn.
const jar = { values: new Map<string, string>(), settable: true };
let inRequest = true;
vi.mock('next/headers', () => ({
  cookies: async () => {
    if (!inRequest) throw new Error('outside a request');
    return {
      get: (k: string) => (jar.values.has(k) ? { value: jar.values.get(k)! } : undefined),
      set: (k: string, v: string) => {
        if (!jar.settable) throw new Error('Cookies can only be modified in a Server Action or Route Handler');
        jar.values.set(k, v);
      },
    };
  },
}));

describe('demo sandboxes', () => {
  it('knows which statements change a table', async () => {
    const { writeTarget } = await import('@/lib/server/db');
    expect(writeTarget('INSERT INTO watchlists (id) VALUES ($1)')).toBe('watchlists');
    expect(writeTarget('  update ledger set x = 1')).toBe('ledger');
    expect(writeTarget('DELETE FROM cache WHERE key = $1')).toBe('cache');
    expect(writeTarget('SELECT * FROM ledger')).toBeNull();
  });

  it('gives a visitor their own copy on their first change, invisible to everyone else', async () => {
    process.env.DEMO_MODE = '1';
    const { q, SANDBOX_COOKIE } = await import('@/lib/server/db');
    inRequest = false;
    await q(`INSERT INTO watchlists (id, name, tickers, created_by) VALUES ('shared', 'Shared', '[]', 'demo')`);
    inRequest = true;

    // Drawing a page: no cookie can be set, so nothing is copied and the shared data is read.
    jar.settable = false;
    expect((await q('SELECT id FROM watchlists')).map((r) => r.id)).toEqual(['shared']);
    expect(jar.values.size).toBe(0);

    // A route handler: the first change makes a copy and sets the cookie.
    jar.settable = true;
    await q(`INSERT INTO watchlists (id, name, tickers, created_by) VALUES ('mine', 'Mine', '[]', 'visitor')`);
    const id = jar.values.get(SANDBOX_COOKIE);
    expect(id).toMatch(/^[a-f0-9]{16}$/);
    expect((await q('SELECT id FROM watchlists ORDER BY id')).map((r) => r.id)).toEqual(['mine', 'shared']);

    // Another visitor (no cookie) still sees only the shared data.
    jar.values.clear();
    jar.settable = false;
    expect((await q('SELECT id FROM watchlists')).map((r) => r.id)).toEqual(['shared']);

    // The shared cache stays shared, whoever writes to it.
    jar.values.set(SANDBOX_COOKIE, id!);
    await q(`INSERT INTO cache (key, value) VALUES ('k', '1'::jsonb)`);
    jar.values.clear();
    expect(await q(`SELECT key FROM cache WHERE key = 'k'`)).toHaveLength(1);
    delete process.env.DEMO_MODE;
  });
});
