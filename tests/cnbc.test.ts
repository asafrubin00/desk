import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/db', () => ({ cacheGet: async () => null, cacheSet: async () => {} }));
import { cnbcSymbol, getSeries } from '@/lib/server/market';

afterEach(() => vi.unstubAllGlobals());

describe('CNBC symbols', () => {
  it('maps tickers and Yahoo suffixes', () => {
    expect(cnbcSymbol({ ticker: 'BAESY' })).toBe('BAESY');
    expect(cnbcSymbol({ ticker: 'BRK.B', yahoo: 'BRK-B' })).toBe('BRK.B');
    expect(cnbcSymbol({ ticker: 'GALD', yahoo: 'GALD.SW' })).toBe('GALD-CH');
    expect(cnbcSymbol({ ticker: '^GSPC', cnbc: '.SPX' })).toBe('.SPX');
    expect(cnbcSymbol({ ticker: '0700-HK' })).toBe('700-HK');
  });
});

describe('provider order', () => {
  it('falls through Nasdaq to CNBC and parses its bars and quote', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(new URL(url).host);
      if (url.includes('api.nasdaq.com')) return new Response('{"data":null}', { status: 200 });
      if (url.includes('ts-api.cnbc.com'))
        return Response.json({ barData: { priceBars: [
          { close: '97.10', tradeTime: '20261007000000' },
          { close: '97.55', tradeTime: '20261008000000' },
          { close: '98.20', tradeTime: '20261009000000' },
        ] } });
      if (url.includes('quote.cnbc.com'))
        return Response.json({ FormattedQuoteResult: { FormattedQuote: [{ last: '98.50', last_time: '2026-10-09', previous_day_closing: '97.55' }] } });
      throw new Error('unexpected ' + url);
    });
    const s = await getSeries({ ticker: 'BAESY', nasdaq: 'stocks' }, '2026-10-01');
    expect(s.source).toBe('CNBC');
    expect(s.points.map((p) => p.date)).toEqual(['2026-10-07', '2026-10-08', '2026-10-09']);
    expect(s.last).toBe(98.5);
    expect(s.prevClose).toBe(97.55);
    expect(calls.some((h) => h.includes('yahoo'))).toBe(false);
  });
});
