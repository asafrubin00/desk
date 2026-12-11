import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { mondayOf, parseCalendar } from '@/lib/server/calendar';
import { rankMatches } from '@/lib/server/symbols';
import { analystUrl } from '@/components/dash/bits';

describe('earnings calendar', () => {
  it('parses Nasdaq rows', () => {
    const [r] = parseCalendar('2026-10-14', [
      { symbol: 'ASML', name: 'ASML Holding N.V.', time: 'time-pre-market', marketCap: '$682,108,320,000', epsForecast: '$12.47', noOfEsts: '3', lastYearEPS: '$6.41', fiscalQuarterEnding: 'Sep/2026' },
    ]);
    expect(r).toEqual({ date: '2026-10-14', ticker: 'ASML', name: 'ASML Holding N.V.', time: 'before open', marketCap: 682108320000, epsForecast: 12.47, estimates: 3, lastYearEps: 6.41, quarter: 'Sep/2026' });
    expect(parseCalendar('2026-10-14', [{ symbol: 'X', epsForecast: '($0.12)', marketCap: 'N/A', noOfEsts: 'N/A' }])[0]).toMatchObject({ epsForecast: -0.12, marketCap: null, estimates: null, time: null });
  });
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-10-10')).toBe('2026-10-05'); // Sat
    expect(mondayOf('2026-10-12')).toBe('2026-10-12'); // Mon
    expect(mondayOf('2026-10-18')).toBe('2026-10-12'); // Sun
  });
});

describe('company search', () => {
  it('puts main listings first and drops cross-listing noise', () => {
    const r = rankMatches('galderma', [
      { ticker: 'PY30-FF', name: 'Galderma', exchange: 'Frankfurt Stock Exchange' },
      { ticker: '1GALD-IT', name: 'Galderma', exchange: 'Milan Stock Exchange' },
      { ticker: 'GALDY', name: 'Galderma', exchange: 'OTCPK' },
      { ticker: 'GALD-CH', name: 'Galderma', exchange: 'Swiss Exchange' },
    ]);
    expect(r.map((x) => x.ticker)).toEqual(['GALD-CH', 'GALDY']);
    const a = rankMatches('aapl', [
      { ticker: 'APC-DE', name: 'Apple Inc.', exchange: 'XETRA' },
      { ticker: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ' },
    ]);
    expect(a[0].ticker).toBe('AAPL');
  });
  it('links consensus to Nasdaq', () => {
    expect(analystUrl('MSFT')).toBe('https://www.nasdaq.com/market-activity/stocks/msft/analyst-research');
  });
});


import { migrateMembers } from '@/lib/server/assessments';
describe('decision-makers', () => {
  it('keeps the list as saved, and an old setting without one becomes empty', () => {
    expect(migrateMembers([{ name: 'Me', email: 'me@example.com' }])).toEqual([{ name: 'Me', email: 'me@example.com' }]);
    expect(migrateMembers(undefined as never)).toEqual([]);
  });
});
