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

describe('widget layout', () => {
  // Runs the script against a stand-in for Scriptable and returns the chart's size.
  async function run(family: string, screen: [number, number] | null, n = 3) {
    const any: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : any), apply: () => any, construct: () => any as object, set: () => true });
    const sizes: number[][] = [];
    const lines = Array.from({ length: n }, (_, i) => ({ key: `k${i}`, label: 'Portfolio', color: '#fff', ret: 0.1, month: 0.01, points: [['a', 0], ['b', 0.1]] }));
    const env: Record<string, unknown> = {
      Color: any, Font: any, Point: any, Rect: any, Path: any, DrawContext: any, ListWidget: any, Script: any, FileManager: any,
      Size: class { constructor(w: number, h: number) { sizes.push([w, h]); } },
      Request: class { response = { statusCode: 200 }; headers = {}; async loadJSON() { return { lines, startLabel: '1 Jan', asOf: '2026-12-23T10:00:00Z' }; } },
      config: { widgetFamily: family, runsInWidget: true },
      Device: { isPad: () => !!screen, screenSize: () => ({ width: screen?.[0], height: screen?.[1] }) },
    };
    await new Function(...Object.keys(env), `return (async () => {${widgetScript('c', 'https://desk.example')}})()`)(...Object.values(env));
    return sizes.at(-1)!;
  }
  it('keeps the iPhone sizes', async () => {
    expect(await run('small', null)).toEqual([128, 52]);
    expect(await run('medium', null)).toEqual([170, 104]);
    expect(await run('large', null)).toEqual([300, 190]);
    expect(await run('extraLarge', null)).toEqual([300, 190]);
  });
  it.each([
    ['iPad mini', [744, 1133], 141, 305.5, 634.5],
    ['iPad mini on its side', [1133, 744], 141, 305.5, 634.5],
    ['iPad Air 11', [820, 1180], 155, 342, 715.5],
    ['iPad Pro 13', [1024, 1366], 170, 378.5, 795],
    ['an unknown iPad', [900, 1300], 141, 305.5, 634.5],
  ] as [string, [number, number], number, number, number][])('fits %s', async (_name, screen, small, wide, xl) => {
    // Room left inside the margins, less the heading and (beside or below the chart) the legend.
    const fits = ([w, h]: number[], maxW: number, maxH: number) => {
      expect(w).toBeGreaterThan(100);
      expect(h).toBeGreaterThan(35);
      expect(w).toBeLessThanOrEqual(maxW);
      expect(h).toBeLessThanOrEqual(maxH);
    };
    fits(await run('small', screen), small - 28, small - 24 - 21 - 6 - 3 * 16);
    fits(await run('medium', screen), wide - 28 - 12 - 120, small - 24 - 21);
    fits(await run('large', screen), wide - 28, wide - 24 - 21 - 26 - 3 * 22);
    fits(await run('extraLarge', screen), xl - 28 - 20 - 200, wide - 24 - 21);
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
