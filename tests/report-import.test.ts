import { describe, expect, it } from 'vitest';
import { htmlPages, statementPages } from '@/lib/server/annual-report/pages';
import { pdfLinks } from '@/lib/server/annual-report/fetch';
import { verifyFigure } from '@/lib/server/annual-report/read';

const filler = (n: number) => `<p>${'The company makes software used by many people around the world. '.repeat(n)}</p>`;
const statement = (title: string, rows: [string, string, string][]) =>
  `<div style="page-break-before:always"><p>${title}</p><table>${rows
    .map(([l, a, b]) => `<tr><td><div>${l}</div></td><td>&#8203;</td><td><p>$</p></td><td><p>${a}</p></td><td>&#160;</td><td>${b}</td></tr>`)
    .join('\n')}</table></div>`;

describe('reading an SEC filing or prospectus as HTML', () => {
  const html = `<html><head><style>p{}</style></head><body>${filler(40)}${Array.from({ length: 6 }, () => `<div style="page-break-after:always">${filler(10)}</div>`).join('')}
    ${statement('Consolidated statements of operations', [['Revenue', '1,306,404', '671,053'], ['Net income (loss)', '(204)', '88,997'], ['Diluted earnings per share', '(0.00)', '0.15']])}
    ${statement('Consolidated statements of cash flows', [['Net cash provided by operating activities', '512,001', '230,114'], ['Purchases of property and equipment', '(4,120)', '(3,001)']])}
    ${filler(10)}</body></html>`;
  const pages = htmlPages(html);

  it('keeps each table row on one line, without invisible characters', () => {
    const p = pages.find((x) => x.startsWith('Consolidated statements of operations'))!;
    expect(p).toContain('Revenue $ 1,306,404 671,053');
    expect(p).toContain('Net income (loss) $ (204) 88,997');
    expect(p).not.toMatch(/​/);
  });

  it('finds US-style plural statement titles', () => {
    const chosen = statementPages(pages).map((n) => pages[n - 1].split('\n')[0]);
    expect(chosen).toContain('Consolidated statements of operations');
    expect(chosen).toContain('Consolidated statements of cash flows');
  });

  it('a figure quoted from an HTML row verifies against its page', () => {
    const n = pages.findIndex((x) => x.startsWith('Consolidated statements of operations')) + 1;
    const f = verifyFigure({ field: 'revenue', periodEnd: '2025-12-31', printed: '1,306,404', multiplier: 1000, page: n, quote: 'Revenue $ 1,306,404 671,053' }, pages, [n]);
    expect(f.status).toBe('verified');
    expect(f.value).toBe(1_306_404_000);
  });

  it('cuts filings without page breaks at statement titles and strips dot leaders', () => {
    const body = `${filler(200)}<p>Consolidated Statements of Operations</p><p>Revenue ........................ $18,674 $14,015</p>${filler(50)}`;
    const p = htmlPages(body);
    const st = p.find((x) => x.startsWith('Consolidated Statements of Operations'));
    expect(st).toBeDefined();
    expect(st).toContain('Revenue $18,674 $14,015');
  });
});

describe('links on an investor-relations page', () => {
  it('puts the annual report first and resolves relative links', () => {
    const html = `<a href="/files/esg-report-2025.pdf">Sustainability report 2025</a>
      <a href="/files/results-presentation.pdf">Results presentation</a>
      <a href="https://cdn.example.com/AR2025.pdf?v=2">Annual Report 2025</a>
      <a href="/about">About us</a>`;
    const links = pdfLinks(html, 'https://www.example.com/investors/');
    expect(links[0]).toEqual({ url: 'https://cdn.example.com/AR2025.pdf?v=2', text: 'Annual Report 2025' });
    expect(links.map((l) => l.url)).toContain('https://www.example.com/files/esg-report-2025.pdf');
    expect(links).toHaveLength(3);
  });
});

import { yahooHomeListings } from '@/lib/server/symbols';
import { listingFromYahooMeta } from '@/lib/server/market';

describe('Johannesburg listings', () => {
  it('turns Yahoo search results into JSE listings, leaving out notes and other exchanges', () => {
    const out = yahooHomeListings([
      { symbol: 'FSR.JO', shortname: 'Firstrand Ltd', longname: 'FirstRand Limited', quoteType: 'EQUITY' },
      { symbol: 'JPETNQ.JO', shortname: 'FNB ETN on JPMORGQ', quoteType: 'EQUITY' },
      { symbol: 'FANDY', shortname: 'Firstrand Limited', quoteType: 'EQUITY' },
      { symbol: 'FSR.F', shortname: 'Firstrand Ltd.', quoteType: 'EQUITY' },
    ]);
    expect(out).toEqual([{ ticker: 'FSR-ZA', name: 'FirstRand Limited', exchange: 'Johannesburg Stock Exchange' }]);
  });

  it('reads a Yahoo quote in cents as rand', () => {
    const q = listingFromYahooMeta({ regularMarketPrice: 9142, currency: 'ZAc', fullExchangeName: 'Johannesburg', longName: 'FirstRand Limited', regularMarketTime: 1793631797, gmtoffset: 7200 }, 'FSR-ZA');
    expect(q).toMatchObject({ price: 91.42, currency: 'ZAR', exchange: 'Johannesburg', name: 'FirstRand Limited' });
  });
});

import { canonTicker } from '@/lib/ticker';
import { tvHomeListings } from '@/lib/server/tradingview';
import { rankMatches } from '@/lib/server/symbols';

describe('tickers and listings anywhere', () => {
  it('writes every spelling of a ticker one way', () => {
    expect(canonTicker('RHM.DE')).toBe('RHM-DE');
    expect(canonTicker('rhm-de')).toBe('RHM-DE');
    expect(canonTicker('ALICORC1.PE')).toBe('ALICORC1-PE');
    expect(canonTicker('BA.-GB')).toBe('BA.-GB');
    expect(canonTicker('brk/b')).toBe('BRK.B');
    expect(canonTicker('BF-B')).toBe('BF.B');
  });

  it('keeps only primary listings from TradingView, as Desk tickers', () => {
    const out = tvHomeListings([
      { symbol: 'FSRA', description: 'FirstRand Limited', type: 'stock', exchange: 'GETTEX', country: 'DE' },
      { symbol: 'FSR', description: 'FirstRand Limited', type: 'stock', exchange: 'JSE', country: 'ZA', is_primary_listing: true },
      { symbol: 'ALICORC1', description: 'Alicorp SAA', type: 'stock', exchange: 'BVL', country: 'PE', is_primary_listing: true },
      { symbol: 'ASM', description: 'ASM International NV', type: 'stock', exchange: 'EURONEXT', country: 'NL', is_primary_listing: true },
    ]);
    expect(out.map((o) => o.ticker)).toEqual(['FSR-ZA', 'ALICORC1-PE', 'ASM-NL']);
  });

  it('ranks the US listing, then the home listing, then foreign copies and OTC', () => {
    const rows = [
      { ticker: 'FANDY', name: 'FirstRand Ltd', exchange: 'OTCQB' },
      { ticker: 'FSR-ZA', name: 'FirstRand Limited', exchange: 'Johannesburg Stock Exchange' },
      { ticker: 'RHM3-GB', name: 'Leverage Shares 3x Long FirstRand ETP', exchange: 'London Stock Exchange' },
    ];
    expect(rankMatches('FirstRand', rows, new Set(['FSR-ZA'])).map((r) => r.ticker)).toEqual(['FSR-ZA', 'FANDY']);
    const apple = [
      { ticker: '2788-JP', name: 'Apple International Co., Ltd.', exchange: 'Tokyo Stock Exchange' },
      { ticker: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
    ];
    expect(rankMatches('Apple', apple, new Set(['2788-JP']))[0].ticker).toBe('AAPL');
  });
});
