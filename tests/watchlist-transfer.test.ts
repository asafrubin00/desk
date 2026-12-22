import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildExport, mergeNote, narrowExport, parseTransfer } from '@/lib/watchlist-transfer';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));

const src = {
  name: 'Ideas',
  tickers: ['MSFT', 'FSR-ZA', 'AAPL'],
  tagDefs: [
    { name: 'Very interesting', color: 3 },
    { name: 'Later', color: 5 },
  ],
  tags: { MSFT: ['Very interesting'] } as Record<string, string[]>,
  companies: new Map([
    ['MSFT', { name: 'Microsoft', note: 'Cloud margins.' }],
    ['FSR-ZA', { name: 'FirstRand', note: '' }],
  ]),
};

describe('watchlist export format', () => {
  it('exports the whole list with names, notes and only the tags in use', () => {
    const f = buildExport(src);
    expect(f.format).toBe('desk-watchlist');
    expect(f.items.map((i) => i.ticker)).toEqual(['MSFT', 'FSR-ZA', 'AAPL']);
    expect(f.items[0]).toEqual({ ticker: 'MSFT', name: 'Microsoft', note: 'Cloud margins.', tags: ['Very interesting'] });
    expect(f.items[2]).toEqual({ ticker: 'AAPL' });
    expect(f.tagDefs).toEqual([{ name: 'Very interesting', color: 3 }]);
  });

  it('exports chosen companies only, and can leave notes and tags out', () => {
    const f = buildExport(src, { tickers: ['fsr-za', 'MSFT'], notes: false, tags: false });
    expect(f.items).toEqual([{ ticker: 'MSFT', name: 'Microsoft' }, { ticker: 'FSR-ZA', name: 'FirstRand' }]);
    expect(f.tagDefs).toEqual([]);
    const n = narrowExport(buildExport(src), { tickers: ['AAPL'] });
    expect(n.items).toEqual([{ ticker: 'AAPL' }]);
    expect(n.tagDefs).toEqual([]);
  });

  it('reads its own export back', () => {
    const p = parseTransfer(JSON.stringify(buildExport(src)));
    expect(p.ok && p.name).toBe('Ideas');
    expect(p.ok && p.items.length).toBe(3);
    expect(p.ok && p.tagDefs).toEqual([{ name: 'Very interesting', color: 3 }]);
  });

  it('reads a plain list of tickers', () => {
    const p = parseTransfer('msft, $AAPL\nBRK.B; msft');
    expect(p.ok && p.items.map((i) => i.ticker)).toEqual(['MSFT', 'AAPL', 'BRK.B']);
  });

  it('says what is wrong with bad input', () => {
    expect(parseTransfer('').ok).toBe(false);
    expect(parseTransfer('{"format":"desk-watchlist","items":[').ok).toBe(false);
    expect(parseTransfer('{"format":"something-else","items":[]}').ok).toBe(false);
    expect(parseTransfer('{"format":"desk-watchlist","version":99,"items":[{"ticker":"MSFT"}]}').ok).toBe(false);
    const bad = parseTransfer('MSFT <script>');
    expect(bad.ok).toBe(false);
  });

  it('adds an imported note below the current one, once', () => {
    expect(mergeNote('', 'New.')).toBe('New.');
    expect(mergeNote('Old.', 'New.')).toBe('Old.\n\nNew.');
    expect(mergeNote('Old.\n\nNew.', 'New.')).toBe('Old.\n\nNew.');
  });
});

describe('watchlist import and who may use it', () => {
  const user = { email: 'owner@example.com', name: 'Owner' };
  let srv: typeof import('@/lib/server/watchlist-transfer');
  let companies: typeof import('@/lib/server/companies');
  let db: typeof import('@/lib/server/db');

  beforeAll(async () => {
    srv = await import('@/lib/server/watchlist-transfer');
    companies = await import('@/lib/server/companies');
    db = await import('@/lib/server/db');
  });
  afterEach(() => {
    delete process.env.WATCHLIST_TRANSFER_EMAILS;
    delete process.env.DEMO_MODE;
  });

  it('is closed unless limited to named emails', () => {
    expect(srv.canTransferWatchlists(user)).toBe(false);
    process.env.WATCHLIST_TRANSFER_EMAILS = ' ';
    expect(srv.canTransferWatchlists(user)).toBe(false);
    process.env.WATCHLIST_TRANSFER_EMAILS = 'Owner@Example.com, other@example.com';
    expect(srv.canTransferWatchlists(user)).toBe(true);
    expect(srv.canTransferWatchlists({ email: 'partner@example.com', name: 'P' })).toBe(false);
  });

  it('is always closed in the demo, even to a named email', () => {
    process.env.DEMO_MODE = '1';
    process.env.WATCHLIST_TRANSFER_EMAILS = user.email;
    expect(srv.canTransferWatchlists(user)).toBe(false);
  });

  it('imports into a new list, then adds to it without duplicating, and exports it again', async () => {
    const p = parseTransfer(JSON.stringify(buildExport(src)));
    if (!p.ok) throw new Error(p.error);
    const r = await srv.importWatchlist({ name: 'Ideas' }, p, { notes: true, tags: true }, user);
    expect(r).toMatchObject({ name: 'Ideas', created: true, added: 3, already: 0, notes: 1, tagged: 1 });

    const list = (await companies.listWatchlists()).find((w) => w.id === r.id)!;
    expect(list.tickers).toEqual(['MSFT', 'FSR-ZA', 'AAPL']);
    expect(list.tagDefs).toEqual([{ name: 'Very interesting', color: 3 }]);
    expect(list.tags.MSFT).toEqual(['Very interesting']);
    const [msft] = await db.q<{ name: string; note: string }>(`SELECT name, note FROM companies WHERE ticker = 'MSFT'`);
    expect(msft).toEqual({ name: 'Microsoft', note: 'Cloud margins.' });

    // Same name again: goes into the same list; nothing doubles up.
    const again = await srv.importWatchlist({ name: 'ideas' }, p, { notes: true, tags: true }, user);
    expect(again).toMatchObject({ id: r.id, created: false, added: 0, already: 3, notes: 0, tagged: 0 });

    // Without notes or tags, by id.
    const more = parseTransfer('{"format":"desk-watchlist","version":1,"name":"x","tagDefs":[],"items":[{"ticker":"NVDA","note":"Skip me"}]}');
    if (!more.ok) throw new Error(more.error);
    const r3 = await srv.importWatchlist({ id: r.id }, more, { notes: false, tags: false }, user);
    expect(r3).toMatchObject({ added: 1, notes: 0 });
    expect(await db.q(`SELECT note FROM companies WHERE ticker = 'NVDA'`)).toEqual([]);

    const out = await srv.exportWatchlist(r.id, { tickers: ['MSFT'] });
    expect(out?.items).toEqual([{ ticker: 'MSFT', name: 'Microsoft', note: 'Cloud margins.', tags: ['Very interesting'] }]);
  });
});
