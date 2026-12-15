import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));

describe('quick add to a new list', () => {
  const email = 'owner@example.com';
  let quick: typeof import('@/lib/server/quick-add');
  let companies: typeof import('@/lib/server/companies');

  beforeAll(async () => {
    quick = await import('@/lib/server/quick-add');
    companies = await import('@/lib/server/companies');
  });

  it('creates the list by name, then reuses it (any case) instead of making a second', async () => {
    const r = await quick.quickAdd(email, { ticker: 'msft', newList: '  Nuclear ' });
    expect(r).toMatchObject({ added: true, message: 'Created Nuclear and added MSFT.' });
    const again = await quick.quickAdd(email, { ticker: 'OKLO', newList: 'nuclear' });
    expect(again).toMatchObject({ watchlistId: r.watchlistId, added: true, message: 'Added OKLO to Nuclear.' });
    const lists = (await companies.listWatchlists()).filter((w) => w.name.toLowerCase() === 'nuclear');
    expect(lists).toHaveLength(1);
    expect(lists[0].tickers).toEqual(['MSFT', 'OKLO']);
    // It's now the list used last, so the popup offers it first next time.
    expect((await quick.quickLists(email)).last).toBe(r.watchlistId);
  });

  it('still adds to an existing list by id', async () => {
    const id = await companies.createWatchlist('Banks', { email, name: 'owner' });
    expect(await quick.quickAdd(email, { ticker: 'JPM', watchlistId: id })).toMatchObject({ watchlistId: id, message: 'Added JPM to Banks.' });
    await expect(quick.quickAdd(email, { ticker: 'JPM', watchlistId: 'gone' })).rejects.toThrow('no longer exists');
  });
});
