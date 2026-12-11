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
