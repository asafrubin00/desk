import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CompanyFacts } from '@/lib/server/xbrl';
import type { Submissions } from '@/lib/server/sec';
import type { PriceQuote } from '@/lib/dataset';
import { assembleDataset, type ForeignInfo } from '@/lib/server/build';
import { buildFinancials } from '@/lib/server/xbrl';
import { filingRate, impliedAdsRatio, reportingCurrencyOf, restateFacts } from '@/lib/server/foreign';
import { analyse, defaultAssumptions } from '@/lib/calc/analysis';

const NOW = Date.parse('2026-10-11T12:00:00Z');
const fixture = (t: string) => ({
  facts: JSON.parse(fs.readFileSync(path.join(__dirname, `fixtures/${t}.facts.json`), 'utf8')) as CompanyFacts,
  subs: JSON.parse(fs.readFileSync(path.join(__dirname, `fixtures/${t}.submissions.json`), 'utf8')) as Submissions,
});
const quote = (price: number): PriceQuote => ({
  price, currency: 'USD', asOf: '2026-10-09T20:00:00Z', provider: 'test', providerNote: '', exchange: 'NYSE', stale: false, staleReason: null,
  fetchedAt: '2026-10-10T12:00:00.000Z', error: null, splits: [],
});

/** The same steps buildDataset takes, with the rate and market value supplied. */
function load(t: string, price: number, marketCap: number, perUsd?: number) {
  const { facts, subs } = fixture(t);
  const currency = reportingCurrencyOf(facts)!;
  const rate = currency === 'USD' ? 1 : (perUsd ?? filingRate(facts, currency)!.perUsd);
  const raw = buildFinancials(facts, (a) => a);
  const ordinary = raw.latestDiluted?.value ?? raw.coverShares!.value;
  const ratio = impliedAdsRatio(ordinary, price, marketCap);
  const foreign: ForeignInfo = { currency, perUsd: rate, rateAsOf: '2026-10-09', rateSource: 'test', adsRatio: ratio ?? 1, ratioFound: !!ratio, is20F: true, ifrs: !!facts.facts['ifrs-full'] };
  const restated = restateFacts(facts, currency, rate, ratio ?? 1);
  const ds = assembleDataset({ ticker: t, match: { name: subs.name, ticker: t }, cik: Number(subs.cik), subs, facts: restated, price: quote(price), now: NOW, foreign });
  return { ds, currency, rate, ratio, an: analyse(ds, defaultAssumptions(ds)) };
}

describe('foreign filers (Form 20-F)', () => {
  it('TSMC: reports in TWD, one US share is five ordinary shares', () => {
    const { ds, currency, rate, ratio, an } = load('TSM', 457.99, 2_351_094_538_032);
    expect(currency).toBe('TWD');
    expect(rate).toBeGreaterThan(25);
    expect(rate).toBeLessThan(40);
    expect(ratio).toBe(5);
    expect(ds.route.supported).toBe(true);
    const fy = ds.annual.at(-1)!;
    // EPS per US share in USD: per-share TWD ÷ rate × 5.
    expect(fy.epsDiluted!.value).toBeGreaterThan(5);
    expect(fy.epsDiluted!.value).toBeLessThan(15);
    expect(ds.flags.find((f) => f.code === 'depositary-ratio')?.message).toMatch(/represents 5 ordinary shares/);
    expect(ds.flags.find((f) => f.code === 'currency-converted')).toBeTruthy();
    // The FY2025 20-F is filed but not yet in the SEC's data, so the P/E uses FY2024 and says so.
    expect(fy.label).toBe('FY2024');
    expect(ds.flags.find((f) => f.code === 'annual-not-in-data')?.severity).toBe('material');
    const pe = an.multiples[1].value;
    expect(pe.ok && pe.value).toBeGreaterThan(40);
    expect(pe.ok && pe.value).toBeLessThan(80);
  });

  it('Novo Nordisk: DKK, one-for-one', () => {
    const { ds, ratio, an } = load('NVO', 38.18, 171_095_235_293, 6.45);
    expect(ratio).toBe(1);
    expect(ds.route.supported).toBe(true);
    const fy = ds.annual.at(-1)!;
    expect(fy.revenue!.value / 1e9).toBeCloseTo(309.064 / 6.45, 0);
    expect(fy.ocf).not.toBeNull();
    expect(fy.capex).not.toBeNull();
    expect(an.cashFlow.base.ok).toBe(true);
  });

  it('Shell: reports in USD, one US share is two ordinary shares', () => {
    const { ds, ratio, currency } = load('SHEL', 100.2, 277_105_177_011);
    expect(currency).toBe('USD');
    expect(ratio).toBe(2);
    expect(ds.route.supported).toBe(true);
    expect(ds.flags.find((f) => f.code === 'currency-converted')).toBeUndefined();
    expect(ds.shares.latestDiluted!.value).toBeLessThan(3.5e9);
    // Diluted EPS per ordinary share ($3.00 in FY2025) restated per US share.
    expect(ds.annual.at(-1)!.epsDiluted!.value).toBeCloseTo(6, 1);
    expect(ds.annual.at(-1)!.capex).not.toBeNull();
    expect(ds.flags.find((f) => f.code === 'depositary-ratio')?.message).toMatch(/IFRS/);
  });

  it('ASML: US GAAP tags in EUR', () => {
    const { ds, currency, ratio } = load('ASML', 1769.79, 686_174_485_706, 0.86);
    expect(currency).toBe('EUR');
    expect(ratio).toBe(1);
    expect(ds.route.supported).toBe(true);
    expect(ds.annual.at(-1)!.revenue).not.toBeNull();
    expect(ds.flags.find((f) => f.code === 'depositary-ratio')?.message).not.toMatch(/IFRS/);
  });

  it('snaps the depositary ratio only when the figures point clearly to one', () => {
    expect(impliedAdsRatio(19.235e9, 105.7, 269.79e9)).toBe(8);
    expect(impliedAdsRatio(1e9, 100, 100e9 / 1.5)).toBeNull();
  });
});
