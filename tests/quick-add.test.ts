import { describe, expect, it } from 'vitest';
import { guessNames } from '@/lib/server/quick-add';

describe('quick add name guessing (no AI)', () => {
  it('pulls company-looking phrases from a headline', () => {
    const g = guessNames('Why Hims & Hers and Robinhood are this year’s retail darlings');
    expect(g).toContain('Hims & Hers');
    expect(g).toContain('Robinhood');
    expect(g).not.toContain('Why');
  });
  it('pulls words from a link, dropping ids and filler', () => {
    const g = guessNames('https://www.ft.com/content/abc123-oklo-nuclear-startup-signs-deal-with-meta');
    expect(g[0]).toBe('oklo');
    expect(g).toContain('meta');
    expect(g.join(' ')).not.toMatch(/abc123|content|signs/);
  });
});

import { quickAddScript, readQuickAddScript } from '@/lib/quick-add-script';

describe('quick-add script for one or more Desks', () => {
  const code = 'dsk_' + 'a'.repeat(32);
  it('names this Desk and lists any others', () => {
    const one = quickAddScript(code, 'https://one.example');
    expect(one).toContain('const NAME = "Desk";');
    expect(one).not.toContain('const MORE_DESKS');
    const two = quickAddScript(code, 'https://one.example', { name: 'Mine', more: [{ name: 'Work', origin: 'https://two.example/', code: 'dsk_' + 'b'.repeat(32) }] });
    expect(two).toContain('const NAME = "Mine";');
    expect(two).toContain('const MORE_DESKS = [{"name":"Work","origin":"https://two.example","code":"dsk_' + 'b'.repeat(32) + '"}];');
  });
  it('reads the address and code back out of a script, including older ones without a name', () => {
    expect(readQuickAddScript(quickAddScript(code, 'https://one.example', { name: 'Mine' }))).toEqual({ code, origin: 'https://one.example', name: 'Mine' });
    expect(readQuickAddScript(`const CODE = "${code}";\nconst ORIGIN = "https://old.example";\n// …`)).toEqual({ code, origin: 'https://old.example', name: null });
    expect(readQuickAddScript('hello')).toBeNull();
  });
  it('is valid JavaScript', () => {
    const js = quickAddScript(code, 'https://one.example', { more: [{ name: 'Work', origin: 'https://two.example', code }] });
    // Scriptable runs the body as an async function; top-level return is allowed there.
    expect(() => new Function(`return (async () => {${js}})`)).not.toThrow();
  });
});
