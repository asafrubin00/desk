import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));

const user = { email: 'owner@example.com', name: 'Owner' };
const LINK = 'https://other.example.com/api/widget/list#abc_' + 'x'.repeat(32);

// What the other Desk's list link answers, changed by each test.
let served: { status: number; body: unknown } = { status: 200, body: null };
const calls: { url: string; auth: string | null }[] = [];

describe('following another Desk’s list', () => {
  let follow: typeof import('@/lib/server/watchlist-follow');
  let companies: typeof import('@/lib/server/companies');
  let quick: typeof import('@/lib/server/quick-add');
  let db: typeof import('@/lib/server/db');

  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, auth: new Headers(init?.headers).get('authorization') });
      return new Response(JSON.stringify(served.body), { status: served.status });
    });
    follow = await import('@/lib/server/watchlist-follow');
    companies = await import('@/lib/server/companies');
    quick = await import('@/lib/server/quick-add');
    db = await import('@/lib/server/db');
  });
  afterAll(() => vi.unstubAllGlobals());

  const file = (items: unknown[], tagDefs: unknown[] = []) => ({ format: 'desk-watchlist', version: 1, name: 'Nuclear', exportedAt: '2026-12-22T00:00:00Z', tagDefs, items });

  it('reads links from any Desk, and nothing else', () => {
    expect(follow.parseListLink(LINK)).toEqual({ url: 'https://other.example.com/api/widget/list', code: 'abc_' + 'x'.repeat(32) });
    expect(follow.parseListLink('http://other.example.com/api/widget/list#abc_' + 'x'.repeat(32))).toBeNull();
    expect(follow.parseListLink('https://other.example.com/api/widget/performance#abc_' + 'x'.repeat(32))).toBeNull();
    expect(follow.parseListLink('https://other.example.com/api/widget/list')).toBeNull();
  });

  it('makes a copy, sends the code only as a header, then keeps it in step', async () => {
    served = { status: 200, body: file([{ ticker: 'CEG', name: 'Constellation', tags: ['Core'] }, { ticker: 'OKLO', name: 'Oklo' }], [{ name: 'Core', color: 4 }]) };
    const r = await follow.followList(LINK, user);
    expect(r.name).toBe('Nuclear');
    expect(calls.at(-1)).toEqual({ url: 'https://other.example.com/api/widget/list', auth: 'Bearer abc_' + 'x'.repeat(32) });
    let list = (await companies.listWatchlists()).find((w) => w.id === r.id)!;
    expect(list.tickers).toEqual(['CEG', 'OKLO']);
    expect(list.tagDefs).toEqual([{ name: 'Core', color: 4 }]);
    expect(list.tags.CEG).toEqual(['Core']);

    // The other list changes; local edits to the copy are replaced.
    await companies.setWatchlistMember(r.id, 'MSFT', true, user);
    served = { status: 200, body: file([{ ticker: 'OKLO', name: 'Oklo', tags: ['Later'], note: 'Shared note.' }, { ticker: 'SMR', name: 'NuScale' }], [{ name: 'Later', color: 2 }]) };
    expect(await follow.syncFollow(r.id)).toBe(true);
    list = (await companies.listWatchlists()).find((w) => w.id === r.id)!;
    expect(list.tickers).toEqual(['OKLO', 'SMR']);
    expect(list.tagDefs).toEqual([{ name: 'Later', color: 2 }]);
    expect(list.tags).toEqual({ OKLO: ['Later'] });
    // A shared note is added once, however often it syncs.
    await follow.syncFollow(r.id);
    expect((await db.q<{ note: string }>(`SELECT note FROM companies WHERE ticker = 'OKLO'`))[0].note).toBe('Shared note.');

    // A switched-off link: the copy stays as it was, and says so.
    served = { status: 404, body: { error: 'Not found.' } };
    expect(await follow.syncFollow(r.id)).toBe(false);
    const f = (await follow.listFollows()).find((x) => x.watchlistId === r.id)!;
    expect(f).toMatchObject({ host: 'other.example.com', lastError: 'The link was switched off or the list is gone.' });
    expect((await companies.listWatchlists()).find((w) => w.id === r.id)!.tickers).toEqual(['OKLO', 'SMR']);

    // Phone quick add leaves a followed list out; it adds to the original instead.
    expect((await quick.quickLists(user.email)).lists.some((l) => l.id === r.id)).toBe(false);
    await expect(quick.quickAdd(user.email, { ticker: 'CEG', watchlistId: r.id })).rejects.toThrow('no longer exists');

    await expect(quick.quickAdd(user.email, { ticker: 'CEG', newList: 'nuclear' })).rejects.toThrow('follows another Desk');
    expect((await companies.listWatchlists()).filter((w) => w.name.toLowerCase() === 'nuclear')).toHaveLength(1);

    // Stop following: an ordinary list again.
    await follow.unfollow(r.id, user);
    expect(await follow.listFollows()).toEqual([]);
    expect((await quick.quickLists(user.email)).lists.some((l) => l.id === r.id)).toBe(true);
  });

  it('follows a tag’s new colour, and keeps the copy when the answer isn’t an export', async () => {
    served = { status: 200, body: file([{ ticker: 'CEG', tags: ['Core'] }], [{ name: 'Core', color: 4 }]) };
    const r = await follow.followList(LINK, user);
    served = { status: 200, body: file([{ ticker: 'CEG', tags: ['Core'] }], [{ name: 'Core', color: 6 }]) };
    expect(await follow.syncFollow(r.id)).toBe(true);
    expect((await companies.listWatchlists()).find((w) => w.id === r.id)!.tagDefs).toEqual([{ name: 'Core', color: 6 }]);

    // JSON.stringify(200) is "200", which a plain ticker list would accept.
    served = { status: 200, body: 200 };
    expect(await follow.syncFollow(r.id)).toBe(false);
    expect((await companies.listWatchlists()).find((w) => w.id === r.id)!.tickers).toEqual(['CEG']);
    await companies.deleteWatchlist(r.id);
    await follow.syncFollow(r.id);
  });

  it('gives a second list of the same name its own name', async () => {
    served = { status: 200, body: file([{ ticker: 'CEG' }]) };
    expect((await follow.followList(LINK, user)).name).toBe('Nuclear (2)');
  });
});

describe('phone quick-add script', () => {
  it('takes in another Desk’s script whatever its code looks like, and offers New list on each', async () => {
    const { quickAddScript, readQuickAddScript } = await import('@/lib/quick-add-script');
    const other = 'const CODE = "abc_' + 'a'.repeat(32) + '";\nconst ORIGIN = "https://other.example.com";\n// …';
    expect(readQuickAddScript(other)).toMatchObject({ origin: 'https://other.example.com', code: 'abc_' + 'a'.repeat(32) });
    const s = quickAddScript('dsk_' + 'b'.repeat(32), 'https://mine.example.com', { name: 'Mine', more: [{ name: 'Other', origin: 'https://other.example.com', code: 'abc_' + 'a'.repeat(32) }] });
    expect(s).toContain('＋ New list');
    expect(s).toContain('newList: name');
  });
});
