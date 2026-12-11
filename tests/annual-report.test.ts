import { describe, expect, it } from 'vitest';
import type { ArExtraction, ArFigure } from '@/lib/annual-report';
import { crossChecks, normaliseTax, parsePrinted, verifyFigure } from '@/lib/server/annual-report/read';
import { assembleArDataset, factsFromExtraction } from '@/lib/server/annual-report/dataset';
import { statementPages } from '@/lib/server/annual-report/pages';
import { listingFromCnbc } from '@/lib/server/market';
import { analyse, defaultAssumptions } from '@/lib/calc/analysis';

const pages = [
  'Strategic report. Our people and our purpose.',
  'Consolidated income statement for the year ended 31 December 2025\nNotes 2025 £m 2024 £m\nRevenue 2 28,334 26,277\nOperating profit 3,012 2,691\nProfit before taxation 2,733 2,512\nTaxation expense (507) (432)\nProfit for the year attributable to equity shareholders 2,170 1,965\nEarnings per share Basic 72.0p 64.9p Diluted 71.5p 64.5p',
  'Consolidated cash flow statement\n2025 £m 2024 £m\nNet cash inflow from operating activities 4,113 3,521\nPurchases of property, plant and equipment (1,021) (880)\nEquity dividends paid (947) (887)',
  'Consolidated balance sheet at 31 December 2025\nCash and cash equivalents 3,104 2,820\nTotal equity attributable to equity shareholders 13,890 12,541\nTotal assets 45,567 42,101',
  'Note 9 Earnings per share. Weighted average number of shares used in calculating diluted earnings per share 3,035 3,047 million',
];
const fig = (field: string, periodEnd: string, printed: string, multiplier: number, page: number, quote: string) => ({ field, periodEnd, printed, multiplier, page, quote });

describe('reading an annual report', () => {
  it('parses printed numbers, including brackets for negatives', () => {
    expect(parsePrinted('(1,021)')).toBe(-1021);
    expect(parsePrinted('28,334')).toBe(28334);
    expect(parsePrinted('71.5p')).toBe(71.5);
    expect(parsePrinted('−12.5')).toBe(-12.5);
  });

  it('finds the statement pages', () => {
    expect(statementPages(pages)).toEqual([2, 3, 4, 5]);
  });

  it('accepts a figure whose line is on the page and holds the number', () => {
    const v = verifyFigure(fig('revenue', '2025-12-31', '28,334', 1e6, 2, 'Revenue 2 28,334 26,277'), pages, [2, 3, 4]);
    expect(v).toMatchObject({ status: 'verified', value: 28_334e6 });
  });

  it('stores payments as positive amounts', () => {
    const v = verifyFigure(fig('capex', '2025-12-31', '(1,021)', 1e6, 3, 'Purchases of property, plant and equipment (1,021) (880)'), pages, [2, 3]);
    expect(v.value).toBe(1_021e6);
  });

  it('finds a line cited on the wrong page', () => {
    const v = verifyFigure(fig('ocf', '2025-12-31', '4,113', 1e6, 2, 'Net cash inflow from operating activities 4,113 3,521'), pages, [2, 3]);
    expect(v).toMatchObject({ status: 'verified', page: 3 });
  });

  it('rejects quotes that are not in the report, numbers not in the quote, and odd units', () => {
    expect(verifyFigure(fig('revenue', '2025-12-31', '28,334', 1e6, 2, 'Revenue grew strongly to 28,334'), pages, [2]).status).toBe('unverified');
    expect(verifyFigure(fig('revenue', '2025-12-31', '29,000', 1e6, 2, 'Revenue 2 28,334 26,277'), pages, [2]).why).toMatch(/not in the quoted line/);
    expect(verifyFigure(fig('revenue', '2025-12-31', '28,334', 1e4, 2, 'Revenue 2 28,334 26,277'), pages, [2]).why).toMatch(/multiplier/);
    expect(verifyFigure(fig('epsDiluted', '2025-12-31', '71.5p', 1e6, 2, 'Basic 72.0p 64.9p Diluted 71.5p 64.5p'), pages, [2]).status).toBe('unverified');
  });

  it('stores tax as a positive charge whichever way the report prints it', () => {
    const f = (field: string, printed: string, value: number): ArFigure => ({ ...fig(field, '2025-12-31', printed, 1e6, 2, ''), value, status: 'verified' });
    // Rolls-Royce 2025: profit before tax 6,935, tax (1,099), profit 5,841 (after minorities).
    const bracketed = normaliseTax([f('pretaxIncome', '6,935', 6935), f('incomeTax', '(1,099)', -1099), f('netIncome', '5,841', 5841)]);
    expect(bracketed[1].value).toBe(1099);
    // A credit printed as a positive number in a brackets-for-charges statement: 2,234 + 250 ≈ 2,521.
    const credit = normaliseTax([f('pretaxIncome', '2,234', 2234), f('incomeTax', '250', 250), f('netIncome', '2,521', 2521)]);
    expect(credit[1].value).toBe(-250);
    // A charge printed as a positive number.
    const plain = normaliseTax([f('pretaxIncome', '2,733', 2733), f('incomeTax', '507', 507), f('netIncome', '2,170', 2170)]);
    expect(plain[1].value).toBe(507);
  });

  it('flags EPS that does not match profit ÷ shares (a unit mistake)', () => {
    const base: ArFigure[] = [
      { ...fig('netIncome', '2025-12-31', '2,170', 1e6, 2, ''), value: 2_170e6, status: 'verified' },
      { ...fig('dilutedShares', '2025-12-31', '3,035', 1e6, 5, ''), value: 3_035e6, status: 'verified' },
      { ...fig('epsDiluted', '2025-12-31', '71.5p', 0.01, 2, ''), value: 0.715, status: 'verified' },
    ];
    expect(crossChecks(base, [{ periodStart: '2025-01-01', periodEnd: '2025-12-31' }])).toEqual([]);
    base[2] = { ...base[2], value: 71.5 };
    expect(crossChecks(base, [{ periodStart: '2025-01-01', periodEnd: '2025-12-31' }])[0]).toMatch(/Check the units/);
  });

  it('reads CNBC quotes in pence as pounds', () => {
    expect(listingFromCnbc({ last: '1,860.00', currencyCode: 'GBp', exchange: 'London Stock Exchange', last_time: '2026-10-09' }, 'BA.-GB')).toMatchObject({ price: 18.6, currency: 'GBP', lastDate: '2026-10-09' });
    expect(listingFromCnbc({ last: '12.5', currencyCode: 'EUR' }, 'X')).toMatchObject({ price: 12.5, currency: 'EUR' });
  });
});

describe('dataset from an annual report', () => {
  const ok = (field: string, periodEnd: string, value: number, page = 2): ArFigure => ({ field, periodEnd, printed: '', multiplier: 1, page, quote: '', value, status: 'verified' });
  const ex: ArExtraction = {
    id: 'x1', company: 'Example Defence plc', currency: 'GBP',
    years: [{ periodStart: '2025-01-01', periodEnd: '2025-12-31' }, { periodStart: '2024-01-01', periodEnd: '2024-12-31' }],
    figures: [
      ok('revenue', '2025-12-31', 28_334e6), ok('revenue', '2024-12-31', 26_277e6),
      ok('netIncome', '2025-12-31', 2_170e6), ok('netIncome', '2024-12-31', 1_965e6),
      ok('epsDiluted', '2025-12-31', 0.715), ok('epsDiluted', '2024-12-31', 0.645),
      ok('dilutedShares', '2025-12-31', 3_035e6, 5), ok('dilutedShares', '2024-12-31', 3_047e6, 5),
      ok('ocf', '2025-12-31', 4_113e6, 3), ok('ocf', '2024-12-31', 3_521e6, 3),
      ok('capex', '2025-12-31', 1_021e6, 3), ok('capex', '2024-12-31', 880e6, 3),
      ok('cash', '2025-12-31', 3_104e6, 4), ok('equity', '2025-12-31', 13_890e6, 4), ok('totalAssets', '2025-12-31', 45_567e6, 4),
      { ...ok('dividendsPaid', '2025-12-31', 947e6, 3), status: 'unverified', value: null },
    ],
    files: [{ name: 'ar-2025.pdf', pages: 5, readPages: [2, 3, 4, 5] }],
    checks: [], model: 'test', readAt: '2026-10-11T09:00:00Z', readBy: 'owner@example.com', sourceUrl: 'https://example.com/ar.pdf',
  };
  const price = { price: 24.6, currency: 'USD', asOf: '2026-10-09T16:30:00Z', provider: 'CNBC', providerNote: '', exchange: 'London Stock Exchange', stale: false, staleReason: null, fetchedAt: '2026-10-10T00:00:00Z', error: null, splits: [] };
  const ds = assembleArDataset(ex, { symbol: 'EXD.-GB', name: 'Example Defence', exchange: 'London Stock Exchange' }, price, { perUsd: 0.75, asOf: '2026-10-09', source: 'ECB' });

  it('leaves out unverified figures', () => {
    expect(factsFromExtraction(ex).facts['ifrs-full'].DividendsPaidClassifiedAsFinancingActivities).toBeUndefined();
  });

  it('builds two years in US dollars, per ordinary share', () => {
    expect(ds.route.supported).toBe(true);
    expect(ds.annual.map((a) => a.label)).toEqual(['FY2024', 'FY2025']);
    const fy = ds.annual.at(-1)!;
    expect(fy.revenue!.value).toBeCloseTo(28_334e6 / 0.75, -3);
    expect(fy.epsDiluted!.value).toBeCloseTo(0.715 / 0.75, 6);
    expect(fy.revenue!.src.url).toBe('https://example.com/ar.pdf#page=2');
    expect(ds.balance.cash!.value).toBeCloseTo(3_104e6 / 0.75, -3);
    expect(ds.identity.cik).toBe(0);
    expect(ds.origin?.kind).toBe('annual-report');
    expect(ds.flags.find((f) => f.code === 'annual-report-upload')?.message).toMatch(/1 figure could not be checked/);
    expect(ds.flags.find((f) => f.code === 'currency-converted')).toBeTruthy();
  });

  it('is analysable: P/E and free cash flow work', () => {
    const an = analyse(ds, defaultAssumptions(ds));
    const pe = an.multiples[1].value;
    expect(pe.ok && pe.value).toBeCloseTo(24.6 / (0.715 / 0.75), 1);
    expect(an.cashFlow.base.ok).toBe(true);
  });
});
