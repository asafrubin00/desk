import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));

// The real export/import route, called directly: hiding the buttons isn't enough.
const visitor = { email: 'someone@example.com', name: 'Someone' };
vi.mock('@/lib/server/session', () => ({ requireUser: async () => visitor, Unauthorised: class extends Error {} }));

const URL_ = 'http://localhost/api/watchlists/transfer';
const get = () => new Request(`${URL_}?id=x`);
const post = () => new Request(URL_, { method: 'POST', body: JSON.stringify({ text: 'MSFT', target: { name: 'Ideas' } }) });

describe('the export and import route', () => {
  afterEach(() => {
    delete process.env.WATCHLIST_TRANSFER_EMAILS;
  });

  it.each([undefined, 'owner@example.com'])('answers 404 to a signed-in user who isn’t named (setting: %s)', async (setting) => {
    if (setting) process.env.WATCHLIST_TRANSFER_EMAILS = setting;
    const route = await import('@/app/api/watchlists/transfer/route');
    for (const r of [await route.GET(get(), {}), await route.POST(post(), {})]) {
      expect(r.status).toBe(404);
      expect(await r.json()).toEqual({ error: 'Not found.' });
    }
  });
});
