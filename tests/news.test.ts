import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { dedupe, tagItems, termsFor, type Exposure, type NewsItem } from '@/lib/news';
import { parseFeed } from '@/lib/server/news';

const item = (title: string, summary = ''): NewsItem => ({ id: title.slice(0, 16), title, summary, url: `https://x.com/${encodeURIComponent(title)}`, source: 'T', date: '2026-10-29T10:00:00Z' });
const exp: Exposure[] = [
  { key: 'GOOGL', label: 'Alphabet', books: ['Portfolio'], tickers: ['GOOGL'], terms: termsFor('GOOGL', 'Alphabet') },
  { key: 'META', label: 'Meta Platforms', books: ['Watchlist'], tickers: ['META'], terms: termsFor('META', 'Meta Platforms') },
  { key: 'INTC', label: 'Intel', books: ['Watchlist'], tickers: ['INTC'], terms: termsFor('INTC', 'Intel') },
  { key: 'V', label: 'Visa', books: ['Watchlist'], tickers: ['V'], terms: termsFor('V', 'Visa') },
  { key: 'GLD', label: 'Gold (GLD)', books: ['Portfolio', 'Watchlist'], tickers: ['GLD'], terms: ['gold price', 'bullion', '=Gold'] },
  { key: 'X1', label: 'Acme Widgets', books: ['Companies'], tickers: ['X1'], terms: termsFor('X1', 'Acme Widgets Inc.') },
];
const tags = (t: string, s = '') => tagItems([item(t, s)], exp)[0];

describe('news tagging', () => {
  it('matches companies by name and alias', () => {
    expect(tags('Alphabet earnings miss as AI bites into search').matches.map((m) => m.key)).toEqual(['GOOGL']);
    expect(tags('YouTube ad sales slow').matches.map((m) => m.key)).toEqual(['GOOGL']);
    expect(tags('Acme Widgets beats estimates').matches.map((m) => m.key)).toEqual(['X1']);
  });
  it('avoids common-word false matches', () => {
    expect(tags('A meta-analysis of central bank speeches').matches).toHaveLength(0);
    expect(tags('Military intelligence chiefs warn on cyber').matches).toHaveLength(0);
    expect(tags('US tightens student visa rules').matches).toHaveLength(0);
    expect(tags('Goldman Sachs profits jump').matches).toHaveLength(0);
    expect(tags('Meta to spend $70bn on data centres').matches.map((m) => m.key)).toEqual(['META']);
    expect(tags('Gold hits record as dollar slides').matches.map((m) => m.key)).toEqual(['GLD']);
  });
  it('flags macro', () => {
    expect(tags('Fed cuts interest rates by a quarter point').macro).toBe(true);
    expect(tags('Poundland edges towards collapse').macro).toBe(false);
  });
  it('dedupes the same story', () => {
    const a = item('Stocks rise');
    expect(dedupe([a, { ...a, id: 'z', url: a.url + '?mod=rss' }, item('Stocks  rise!')])).toHaveLength(1);
  });
});

describe('feed parsing', () => {
  it('reads RSS items, CDATA and entities', () => {
    const xml = `<rss><channel><item><title><![CDATA[Shell &amp; BP lift buybacks]]></title><link>https://www.ft.com/content/abc?syn=1</link><pubDate>Thu, 29 Oct 2026 10:40:09 GMT</pubDate><description><![CDATA[<p>Refining margins soar</p>]]></description></item>
    <item><title>No link</title><pubDate>Thu, 29 Oct 2026 10:40:09 GMT</pubDate></item></channel></rss>`;
    const r = parseFeed(xml, 'Financial Times');
    expect(r).toHaveLength(1);
    expect(r[0].title).toBe('Shell & BP lift buybacks');
    expect(r[0].summary).toBe('Refining margins soar');
    expect(r[0].date).toBe('2026-10-29T10:40:09.000Z');
    expect(r[0].id).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('news tagging: themes', () => {
  it('drops a theme already covered by a named company', () => {
    const e: Exposure[] = [
      { key: 'LLY', label: 'Eli Lilly', books: ['Portfolio'], tickers: ['LLY'], terms: termsFor('LLY', 'Eli Lilly') },
      { key: 'theme:obesity', label: 'Obesity drugs', books: ['Portfolio', 'Watchlist'], tickers: ['LLY', 'HIMS'], terms: ['Zepbound', 'GLP-1'] },
    ];
    expect(tagItems([item('Eli Lilly lifts outlook as Zepbound sales soar')], e)[0].matches.map((m) => m.key)).toEqual(['LLY', 'theme:obesity']);
  });
});

describe('themes', async () => {
  const { themesOf } = await import('@/lib/themes');
  it('groups by theme', () => {
    expect(themesOf('NVDA')).toEqual(expect.arrayContaining(['Mag 7', 'AI infrastructure']));
    expect(themesOf('GLD')).toEqual(['Gold']);
    expect(themesOf('XYZ')).toEqual([]);
  });
});
