import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { combine, line, rebase } from '@/lib/widget';
import { widgetScript } from '@/lib/widget-script';

process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-widget-'));

describe('widget returns', () => {
  const p = [
    { date: '2026-07-08', ret: 0.1 },
    { date: '2026-07-09', ret: 0.21 },
    { date: '2026-07-10', ret: 0.1 },
    { date: '2026-07-13', ret: 0.331 },
  ];
  it('rebases from the close before the start', () => {
    const r = rebase(p, '2026-07-10');
    expect(r[0]).toEqual({ date: '2026-07-09', ret: 0 });
    expect(r.at(-1)!.ret).toBeCloseTo(1.331 / 1.21 - 1, 10);
  });
  it('combines baskets by money in each', () => {
    const a = [{ date: 'd1', ret: 0.1 }, { date: 'd2', ret: 0.2 }];
    const b = [{ date: 'd1', ret: -0.1 }, { date: 'd2', ret: 0 }];
    const c = combine([{ weight: 300, path: a }, { weight: 100, path: b }]);
    expect(c[0].ret).toBeCloseTo(0.05, 10);
    expect(c[1].ret).toBeCloseTo(0.15, 10);
  });
  it('a line: since start and last month', () => {
    const l = line('x', 'X', '#000', p, '2026-07-10');
    expect(l.ret).toBeCloseTo(1.331 / 1.21 - 1, 4);
    expect(l.points[0][1]).toBe(0);
  });
  it('script embeds the code safely', () => {
    const s = widgetScript('dsk_abc"def', 'https://desk.example');
    expect(s.startsWith('const CODE = "dsk_abc\\"def";')).toBe(true);
    expect(s).toContain('const ORIGIN = "https://desk.example";');
    // The body is plain JavaScript: it must parse.
    expect(() => new Function(`return (async () => {${s}})`)).not.toThrow();
  });
});

describe('widget access codes', () => {
  it('create, check, switch off', async () => {
    const { createWidgetToken, checkWidgetToken, listWidgetTokens, revokeWidgetToken } = await import('@/lib/server/widget');
    const user = { email: 'a@example.com', name: 'A' } as never;
    const allowed = (e: string) => e === 'a@example.com';
    const t = await createWidgetToken('iPhone', user);
    expect(await checkWidgetToken(t, allowed)).toBe('a@example.com');
    expect(await checkWidgetToken(t + 'x', allowed)).toBeNull();
    expect(await checkWidgetToken(t, () => false)).toBeNull();
    const [c] = await listWidgetTokens('a@example.com');
    expect(c.last_used_at).not.toBeNull();
    await revokeWidgetToken(c.id, user);
    expect(await checkWidgetToken(t, allowed)).toBeNull();
    expect(await listWidgetTokens('a@example.com')).toHaveLength(0);
  });
});
