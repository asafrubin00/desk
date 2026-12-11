import { describe, expect, it } from 'vitest';
import { describeFiling } from '@/lib/server/profile';
import { nasdaqDate, parseRss, yahooSymbol } from '@/lib/server/market';

describe('company page helpers', () => {
  it('describes filings in plain words', () => {
    expect(describeFiling('8-K', '2.02,9.01', '')).toBe('Results announcement');
    expect(describeFiling('8-K', '5.02,5.07,9.01', '')).toBe('Company announcement: board or management change; shareholder vote results');
    expect(describeFiling('10-Q', undefined, '2026-06-30')).toBe('Quarterly report, quarter to 30 Jun 2026');
    expect(describeFiling('10-K/A', undefined, '2025-12-31')).toBe('Annual report (amended), year to 31 Dec 2025');
  });
  it('maps tickers to Yahoo symbols', () => {
    expect(yahooSymbol('BRK.B')).toBe('BRK-B');
    expect(yahooSymbol('BA.-GB')).toBe('BA.L');
    expect(yahooSymbol('GALD-CH')).toBe('GALD.SW');
    expect(yahooSymbol('GALD', 'GALD.SW')).toBe('GALD.SW');
    expect(yahooSymbol('GOOGL')).toBe('GOOGL');
  });
  it('reads Nasdaq dates and RSS headlines', () => {
    expect(nasdaqDate('Sep 4, 2026')).toBe('2026-09-04');
    expect(nasdaqDate('N/A')).toBeNull();
    const xml = `<rss><channel><item><title>Alphabet &amp;amp; Cloud</title><link>https://www.nasdaq.com/articles/x</link><pubDate>Mon, 12 Oct 2026 12:20:00 +0000</pubDate><dc:creator>Zacks</dc:creator></item><item><title>Bad</title><link>javascript:alert(1)</link></item></channel></rss>`;
    const items = parseRss(xml);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: 'Alphabet & Cloud', url: 'https://www.nasdaq.com/articles/x', source: 'Zacks', date: '2026-10-12T12:20:00.000Z' });
  });
});
