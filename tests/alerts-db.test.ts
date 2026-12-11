import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { AttentionItem } from '@/lib/books/attention';

vi.mock('server-only', () => ({}));
process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-alerts-'));

const a = (key: string, title = key): AttentionItem => ({ key, book: 'main', kind: 'flag', title, body: 'b' });

describe('alert history', () => {
  it('records, clears and reopens alerts', async () => {
    const { syncAlerts, listAlerts } = await import('@/lib/server/alerts');
    await syncAlerts('main', [a('x'), a('y')]);
    let rows = await listAlerts();
    expect(rows.map((r) => r.key).sort()).toEqual(['x', 'y']);
    expect(rows.every((r) => r.resolved_at === null)).toBe(true);

    await syncAlerts('main', [a('x', 'x renamed')]);
    rows = await listAlerts();
    expect(rows.find((r) => r.key === 'y')!.resolved_at).not.toBeNull();
    expect(rows.find((r) => r.key === 'x')!.title).toBe('x renamed');
    expect(rows[0].key).toBe('x'); // active first

    await syncAlerts('main', []);
    rows = await listAlerts();
    expect(rows.every((r) => r.resolved_at !== null)).toBe(true);

    await syncAlerts('main', [a('y')]);
    rows = await listAlerts();
    expect(rows.find((r) => r.key === 'y')!.resolved_at).toBeNull();
  });
});
