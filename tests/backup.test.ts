import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-backup-test-'));

// Left out on purpose: re-fetched data, sign-in tokens and phone notification addresses.
const LEFT_OUT = ['cache', 'widget_tokens', 'push_devices', 'demo_sandboxes'];

describe('backup', () => {
  it('covers every table, and keeps personal ones out of the download', async () => {
    const { q } = await import('@/lib/server/db');
    const { exportAll } = await import('@/lib/server/backup');
    const all = (await q<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`)).map((r) => r.t);
    const nightly = Object.keys((await exportAll({ personal: true })).tables);
    expect([...nightly, ...LEFT_OUT].filter((t) => all.includes(t)).sort()).toEqual([...all].sort());
    expect(nightly.filter((t) => !all.includes(t))).toEqual([]);
    const download = Object.keys((await exportAll()).tables);
    expect(download).not.toContain('sketches');
    expect(download).not.toContain('user_prefs');
  }, 60_000);
});
