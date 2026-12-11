import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assembleDataset } from '@/lib/server/build';
import { isStale } from '@/lib/server/price';
import type { CompanyFacts } from '@/lib/server/xbrl';
import type { Submissions } from '@/lib/server/sec';
import type { Dataset, PriceQuote } from '@/lib/dataset';
import { analyse, defaultAssumptions, type Assumptions } from '@/lib/calc/analysis';
import { DEFAULT_PORTFOLIO, fitAnalysis, gaps, statusOf, type Draft, type PortfolioSettings } from '@/lib/assessment';
import { numbersIn, verifyClaim, extractSection } from '@/lib/server/ai';

// Fixed "today" so filing-age checks are deterministic.
const NOW = Date.parse('2026-09-27T12:00:00Z');

const fixture = (t: string) => ({
  facts: JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${t}.facts.json`), 'utf8')) as CompanyFacts,
  subs: JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${t}.submissions.json`), 'utf8')) as Submissions,
});

const quote = (over: Partial<PriceQuote> = {}): PriceQuote => ({
  price: 100,
  currency: 'USD',
  asOf: '2026-09-25T20:00:00.000Z',
  provider: 'test',
  providerNote: '',
  exchange: 'TEST',
  stale: false,
  staleReason: null,
  fetchedAt: '2026-09-27T12:00:00.000Z',
  error: null,
  splits: [],
  ...over,
});

function load(t: string, price: Partial<PriceQuote> = {}, mutate?: (f: CompanyFacts) => void, marketCap?: number): Dataset {
  const { facts, subs } = fixture(t);
  mutate?.(facts);
  return assembleDataset({ ticker: t, match: { name: subs.name, ticker: t }, cik: Number(subs.cik), subs, facts, price: quote(price), now: NOW, marketCap });
}

const bn = (x: number | null | undefined) => (x === null || x === undefined ? null : Math.round(x / 1e6));

describe('Microsoft — heavy capex, latest period is the fiscal year', () => {
  const ds = load('MSFT', { price: 516.17 });

  it('routes to the operating-company method', () => {
    expect(ds.route.route).toBe('operating');
    expect(ds.route.supported).toBe(true);
  });

  it('reads FY2026 figures as filed in the 10-K (USD millions)', () => {
    const fy = ds.annual.at(-1)!;
    expect(fy.label).toBe('FY2026');
    expect(fy.end).toBe('2026-06-30');
    expect(bn(fy.revenue?.value)).toBe(331_839);
    expect(bn(fy.netIncome?.value)).toBe(133_749);
    expect(fy.epsDiluted?.value).toBe(17.95);
    expect(bn(fy.ocf?.value)).toBe(182_935);
    expect(bn(fy.capex?.value)).toBe(115_948);
    expect(bn(fy.financeLeaseAssetsObtained?.value)).toBe(24_608);
    expect(fy.ocf?.src.form).toBe('10-K');
    expect(fy.ocf?.src.accn).toBe('0001193125-26-323660');
    expect(fy.ocf?.src.url).toContain('/789019/000119312526323660/msft-20260630.htm');
    expect(ds.annual.length).toBeGreaterThanOrEqual(5);
  });

  it('labels TTM honestly: the fiscal year is the latest period, not a fallback', () => {
    expect(ds.ttm.ocf.method).toBe('latest-fiscal-year');
    expect(ds.ttm.ocf.through).toBe('2026-06-30');
    expect(ds.ttm.ocf.explanation).toMatch(/no interim report has been filed since/);
    expect(ds.flags.find((f) => f.code.startsWith('ttm-fallback'))).toBeUndefined();
  });

  it('derives Q4 from year-to-date figures', () => {
    const q4 = ds.quarters.find((q) => q.end === '2026-06-30')!;
    expect(q4.label).toBe('Q4 FY2026');
    expect(bn(q4.ocf?.value)).toBe(182_935 - 127_494);
    expect(q4.ocf?.derivation).toMatch(/Derived/);
  });

  it('flags the capex step-up and finance-lease investment', () => {
    const capex = ds.flags.find((f) => f.code === 'capex-step-up');
    expect(capex?.severity).toBe('material');
    expect(capex?.message).toMatch(/FY2023.*FY2026/);
    expect(ds.flags.find((f) => f.code === 'finance-leases')).toBeTruthy();
  });

  it('reads the balance sheet at one date', () => {
    expect(ds.balance.asOf).toBe('2026-06-30');
    expect(bn(ds.balance.cash?.value)).toBe(20_935);
    expect(bn(ds.balance.financeLeaseLiabilities?.value)).toBe(66_594);
    expect(ds.balance.misaligned).toEqual([]);
  });

  it('keeps modelled enterprise value distinct from market enterprise value, with no verdict', () => {
    const an = analyse(ds, defaultAssumptions(ds));
    expect(an.dcf.ok).toBe(true);
    expect(an.market.marketEv.ok).toBe(true);
    if (an.dcf.ok && an.market.marketEv.ok) expect(an.dcf.value.modelledEnterpriseValue).not.toBeCloseTo(an.market.marketEv.value, -6);
    expect(Object.keys(an)).not.toContain('verdict');
  });

  it('cash-flow basis toggles move the base by exactly the reported amounts', () => {
    const a = defaultAssumptions(ds);
    const base = analyse(ds, a).cashFlow.base;
    const withLeases = analyse(ds, { ...a, deductFinanceLeaseAssets: true }).cashFlow.base;
    const withSbc = analyse(ds, { ...a, deductSbc: true }).cashFlow.base;
    if (!base.ok || !withLeases.ok || !withSbc.ok) throw new Error('unavailable');
    expect(base.value - withLeases.value).toBeCloseTo(24_608e6, -3);
    expect(base.value - withSbc.value).toBeCloseTo(12_405e6, -3);
  });

  it('counts finance leases as debt when chosen', () => {
    const a = defaultAssumptions(ds);
    const inc = analyse(ds, { ...a, includeFinanceLeases: true }).netDebt.value;
    const exc = analyse(ds, { ...a, includeFinanceLeases: false }).netDebt.value;
    if (!inc.ok || !exc.ok) throw new Error('unavailable');
    expect(inc.value - exc.value).toBeCloseTo(66_594e6, -3);
  });

  it('removing an investment gain lowers working EPS only once accepted', () => {
    const a = defaultAssumptions(ds);
    const gain = a.adjustments.find((x) => x.id.includes('investment-gains'));
    expect(gain).toBeTruthy();
    expect(gain!.preTaxAmount).toBeLessThan(0);
    const before = analyse(ds, a).earnings.working;
    const after = analyse(ds, { ...a, adjustments: a.adjustments.map((x) => (x.id === gain!.id ? { ...x, status: 'accepted' as const } : x)) }).earnings.working;
    if (!before.ok || !after.ok) throw new Error('unavailable');
    expect(before.value.workingEps).toBe(before.value.reportedEps);
    expect(after.value.workingEps).toBeLessThan(before.value.workingEps);
  });
});

describe('Apple — trailing twelve months from year-to-date interim filings', () => {
  const { facts } = fixture('AAPL');
  const ds = load('AAPL');

  it('builds TTM = FY + YTD − prior YTD, checked against the raw facts', () => {
    const raw = facts.facts['us-gaap'].NetCashProvidedByUsedInOperatingActivities.units.USD;
    const latest = (start: string, end: string) =>
      raw.filter((e) => e.start === start && e.end === end).sort((a, b) => b.filed.localeCompare(a.filed))[0].val;
    const expected = latest('2024-09-29', '2025-09-27') + latest('2025-09-28', '2026-06-27') - latest('2024-09-29', '2025-06-28');
    expect(ds.ttm.ocf.method).toBe('annual-plus-ytd');
    expect(ds.ttm.ocf.through).toBe('2026-06-27');
    expect(ds.ttm.ocf.value).toBe(expected);
    expect(ds.ttm.ocf.parts?.ytd?.src.form).toBe('10-Q');
  });

  it('uses the latest quarterly diluted share count', () => {
    expect(ds.shares.latestDiluted?.src.end).toBe('2026-06-27');
  });

  it('a standard profitable company produces a full analysis', () => {
    const an = analyse(ds, defaultAssumptions(ds));
    expect(an.dcf.ok).toBe(true);
    expect(an.reverse.atPrice.ok).toBe(true);
    for (const c of ['bear', 'base', 'bull'] as const) expect(an.scenarios.cases[c].returnAtPrice.ok).toBe(true);
    expect(an.earnings.reportedEps.ok && an.earnings.reportedEps.value.period).toMatch(/^TTM to 2026-06-27/);
  });
});

describe('Costco — 52/53-week calendar with a 16-week fourth quarter', () => {
  const ds = load('COST');
  it('derives the long fourth quarter', () => {
    const q4 = ds.quarters.find((q) => q.end === '2025-08-31');
    expect(q4?.label).toBe('Q4 FY2025');
    expect(q4?.ocf?.derivation).toMatch(/Derived/);
  });
  it('rolls TTM forward to the latest 10-Q', () => {
    expect(ds.ttm.revenue.method).toBe('annual-plus-ytd');
    expect(ds.ttm.revenue.through).toBe('2026-05-10');
  });
});

describe('Rivian — loss-making', () => {
  const ds = load('RIVN', { price: 14 });
  const an = analyse(ds, defaultAssumptions(ds));
  it('flags losses and negative free cash flow', () => {
    expect(ds.flags.find((f) => f.code === 'loss-making')?.severity).toBe('material');
    expect(ds.flags.find((f) => f.code === 'negative-fcf')?.severity).toBe('material');
  });
  it('refuses the DCF and multiple-based scenarios with reasons rather than producing numbers', () => {
    expect(an.dcf.ok).toBe(false);
    if (!an.dcf.ok) expect(an.dcf.reason).toMatch(/zero or negative|unavailable/i);
    const bear = an.scenarios.cases.bear.exitPrice;
    expect(bear.ok).toBe(false);
    if (!bear.ok) expect(bear.reason).toMatch(/not positive/);
  });
  it('does not present a years-old figure as trailing', () => {
    expect(ds.ttm.financeLeasePrincipal.method).toBe('unavailable');
    expect(ds.ttm.financeLeasePrincipal.explanation).toMatch(/2021/);
  });
});

describe('JPMorgan — assessed as a bank, not on cash flow', () => {
  const ds = load('JPM', { price: 300 });
  const an = analyse(ds, defaultAssumptions(ds));
  it('is routed as a bank and assessed on the bank method', () => {
    expect(ds.route.route).toBe('bank');
    expect(ds.route.supported).toBe(true);
    expect(ds.route.financial).toBe('bank');
    expect(ds.fin?.years.length).toBeGreaterThanOrEqual(5);
  });
  it('reads the bank figures for the latest year', () => {
    const y = ds.fin!.years.at(-1)!;
    expect(y.label).toBe('FY2025');
    expect(bn(y.netInterestIncome?.value)).toBe(95443);
    expect(bn(y.provisions?.value)).toBe(14212);
    expect(bn(y.deposits?.value)).toBe(2559320);
    expect(bn(y.preferred?.value)).toBe(20045);
    // Finite- plus indefinite-lived intangibles
    expect(bn(y.intangibles?.value)).toBe(2600);
  });
  it('works out returns, cost of risk and efficiency in sensible ranges', () => {
    const f = an.financial!;
    const y = f.years.at(-1)!;
    expect(y.rote).toBeGreaterThan(0.15);
    expect(y.rote).toBeLessThan(0.3);
    expect(y.roe!).toBeLessThan(y.rote!);
    expect(y.costOfRisk).toBeGreaterThan(0.002);
    expect(y.costOfRisk).toBeLessThan(0.03);
    expect(y.efficiency).toBeGreaterThan(0.4);
    expect(y.efficiency).toBeLessThan(0.7);
  });
  it('values the bank on price to tangible book, not a DCF', () => {
    const f = an.financial!;
    expect(an.dcf.ok).toBe(false);
    if (!an.dcf.ok) expect(an.dcf.reason).toMatch(/^Not used for banks/);
    expect(f.tbvps.ok && f.bvps.ok && f.tbvps.value < f.bvps.value).toBe(true);
    expect(f.priceToTangibleBook.ok).toBe(true);
    // A justified multiple of (ROE − g)/(COE − g) and the ROE that today's price implies.
    const a = defaultAssumptions(ds);
    expect(a.fin!.tangible).toBe(true);
    if (f.justifiedMultiple.ok) expect(f.justifiedMultiple.value).toBeCloseTo((a.fin!.roe - a.fin!.growth) / (a.fin!.costOfEquity - a.fin!.growth), 10);
    if (f.impliedRoe.ok && f.priceToTangibleBook.ok) expect(f.impliedRoe.value).toBeCloseTo(0.03 + f.priceToTangibleBook.value * 0.07, 10);
  });
  it('runs return scenarios on tangible book value per share', () => {
    const a = defaultAssumptions(ds);
    expect(a.scenarioMetric).toBe('bvps');
    expect(an.scenarios.startMetric.ok).toBe(true);
    expect(an.scenarios.cases.base.returnAtPrice.ok).toBe(true);
    // Base case at today's multiple and book growth from retained earnings: a sane return.
    if (an.scenarios.cases.base.returnAtPrice.ok) expect(Math.abs(an.scenarios.cases.base.returnAtPrice.value)).toBeLessThan(0.4);
  });
  it('does not propose adding back a charge that recurs every year', () => {
    const a = defaultAssumptions(ds);
    expect(a.adjustments.find((x) => x.id.includes('litigation'))).toBeUndefined();
  });
});

describe('Berkshire Hathaway — insurer with no share count in standard tags', () => {
  const ds = load('BRK', { price: 515.62 }, undefined, 1_137_618_269_115);
  const an = analyse(ds, defaultAssumptions(ds));
  it('is routed as an insurer', () => {
    expect(ds.route.financial).toBe('insurer');
  });
  it('implies the share count from market capitalisation and says so', () => {
    expect(ds.shares.coverPage?.value).toBeCloseTo(1_137_618_269_115 / 515.62, 0);
    expect(ds.flags.find((f) => f.code === 'shares-implied')).toBeTruthy();
  });
  it('reads book value and investment gains', () => {
    const y = ds.fin!.years.at(-1)!;
    expect(bn(y.equity?.value)).toBe(717419);
    expect(y.investmentGains).not.toBeNull();
    const f = an.financial!;
    // Book value per B share: equity ÷ implied B-equivalent shares.
    expect(f.bvps.ok && f.bvps.value).toBeGreaterThan(250);
    expect(f.bvps.ok && f.bvps.value).toBeLessThan(450);
    expect(f.priceToBook.ok && f.priceToBook.value).toBeGreaterThan(1);
    expect(f.priceToBook.ok && f.priceToBook.value).toBeLessThan(2.5);
    expect(f.years.at(-1)!.netIncomeExGains).not.toBeNull();
  });
  it('shows earnings excluding investment gains, and treats the missing EPS tag as information', () => {
    const e = an.financial!.earningsExGains;
    expect(e.ok && e.value.perShare).toBeCloseTo(16.36, 1);
    expect(e.ok && e.value.label).toBe('FY2025');
    expect(ds.flags.find((f) => f.code === 'missing-facts')).toBeUndefined();
    expect(ds.flags.find((f) => f.code === 'eps-calculated')?.severity).toBe('info');
  });
  it('defaults to total book, not tangible, for an insurer', () => {
    expect(defaultAssumptions(ds).fin!.tangible).toBe(false);
  });
});

describe('Missing SEC facts', () => {
  const ds = load('MSFT', {}, (f) => {
    for (const t of ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets']) delete f.facts['us-gaap'][t];
  });
  it('flags the gap and makes dependent figures unavailable with a reason', () => {
    expect(ds.flags.find((f) => f.code === 'missing-facts')?.message).toMatch(/capex/);
    const an = analyse(ds, defaultAssumptions(ds));
    expect(an.cashFlow.base.ok).toBe(false);
    expect(an.dcf.ok).toBe(false);
    expect(an.cashFlow.lines.find((l) => l.label.includes('capital expenditure'))?.value).toBeNull();
  });
  it('an empty filer is routed as no-data', () => {
    const empty = load('MSFT', {}, (f) => { f.facts = {}; });
    expect(empty.route.route).toBe('no-data');
  });
});

describe('Stale or unavailable prices', () => {
  it('identifies a stale quote', () => {
    expect(isStale('2026-09-25T20:00:00Z', NOW)).toBeNull();
    expect(isStale('2026-09-01T20:00:00Z', NOW)).toMatch(/days ago/);
    expect(isStale(null, NOW)).toMatch(/did not report/);
  });
  it('with no price, price-dependent figures are unavailable and say why', () => {
    const ds = load('AAPL', { price: null, error: 'Price provider responded 429', asOf: null });
    expect(ds.flags.find((f) => f.code === 'price-unavailable')?.severity).toBe('material');
    const an = analyse(ds, defaultAssumptions(ds));
    expect(an.price.ok).toBe(false);
    expect(an.market.marketCap.ok).toBe(false);
    expect(an.reverse.atPrice.ok).toBe(false);
    expect(an.multiples.every((m) => !m.value.ok || m.label.includes('EV / modelled') === false)).toBe(true);
    // The DCF itself does not need a price.
    expect(an.dcf.ok).toBe(true);
  });
  it('a manually entered price is used and labelled as manual', () => {
    const ds = load('AAPL', { price: null, error: 'down' });
    const a: Assumptions = { ...defaultAssumptions(ds), manualPrice: { value: 250, note: 'Close 25 Sep from broker', enteredAt: '2026-09-27' } };
    const an = analyse(ds, a);
    expect(an.price.ok && an.price.value.manual).toBe(true);
    expect(an.reverse.atPrice.ok).toBe(true);
  });
  it('a stale price is flagged as a caution', () => {
    const ds = load('AAPL', { stale: true, staleReason: 'Last trade was 9 days ago.' });
    expect(ds.flags.find((f) => f.code === 'price-stale')?.severity).toBe('caution');
  });
});

describe('Calculations respond to assumption changes', () => {
  const ds = load('AAPL', { price: 250 });
  const a = defaultAssumptions(ds);
  const perShare = (x: Partial<Assumptions>) => {
    const r = analyse(ds, { ...a, ...x }).dcf;
    if (!r.ok) throw new Error(r.reason);
    return r.value.perShare;
  };
  it('higher growth raises value; higher WACC lowers it; longer forecast at the same fade changes it', () => {
    expect(perShare({ initialGrowth: 0.1 })).toBeGreaterThan(perShare({ initialGrowth: 0.05 }));
    expect(perShare({ wacc: 0.1 })).toBeLessThan(perShare({ wacc: 0.08 }));
    expect(perShare({ years: 15 })).not.toBeCloseTo(perShare({ years: 5 }), 3);
  });
  it('built WACC differs from direct WACC and is used', () => {
    const direct = perShare({ waccMode: 'direct', wacc: 0.09 });
    const built = perShare({ waccMode: 'build', costOfEquity: 0.11, preTaxCostOfDebt: 0.05 });
    expect(built).not.toBeCloseTo(direct, 2);
  });
  it('a lower entry price raises the expected return; the current-price return is unchanged', () => {
    const hi = analyse(ds, { ...a, entryPrice: 250 }).scenarios.cases.base;
    const lo = analyse(ds, { ...a, entryPrice: 200 }).scenarios.cases.base;
    if (!hi.returnAtEntry.ok || !lo.returnAtEntry.ok || !hi.returnAtPrice.ok || !lo.returnAtPrice.ok) throw new Error('unavailable');
    expect(lo.returnAtEntry.value).toBeGreaterThan(hi.returnAtEntry.value);
    expect(lo.returnAtPrice.value).toBeCloseTo(hi.returnAtPrice.value, 12);
  });
});

describe('Split adjustment', () => {
  it('adjusts per-share figures filed before a later split', () => {
    const plain = load('MSFT');
    const split = load('MSFT', { splits: [{ date: '2026-09-01', ratio: 2 }] });
    expect(split.annual.at(-1)!.epsDiluted!.value).toBeCloseTo(plain.annual.at(-1)!.epsDiluted!.value / 2, 9);
    expect(split.shares.latestDiluted!.value).toBeCloseTo(plain.shares.latestDiluted!.value * 2, 0);
    expect(split.annual.at(-1)!.epsDiluted!.derivation).toMatch(/split/);
    expect(split.flags.find((f) => f.code === 'split-adjusted')).toBeTruthy();
  });
});

describe('Readiness', () => {
  const ds = load('MSFT', { price: 516.17 });
  const base: Draft = {
    schema: 1,
    dataset: ds,
    assumptions: defaultAssumptions(ds),
    answers: {},
    fit: { sleeve: null, positionPct: null },
    decision: { choice: null, entryLow: null, entryHigh: null, sizePct: null, owner: '', nextReview: '' },
  };
  it('a new assessment has material gaps', () => {
    expect(statusOf(base, analyse(ds, base.assumptions)).code).toBe('gaps');
  });
  it('an unreviewed AI draft is a gap, not an answer', () => {
    const d = { ...base, answers: { business: { text: '• Sells software [1]', origin: 'ai' as const } } };
    const g = gaps(d, analyse(ds, d.assumptions));
    expect(g.find((x) => x.message.startsWith('What the company sells'))?.message).toMatch(/AI draft not yet reviewed/);
  });
  it('a bank is no longer reported as unsupported, and its gaps speak of bank figures', () => {
    const jpm = load('JPM');
    const d = { ...base, dataset: jpm, assumptions: defaultAssumptions(jpm) };
    const an = analyse(jpm, d.assumptions);
    expect(statusOf(d, an).code).not.toBe('unsupported');
    expect(gaps(d, an).some((g) => g.message === 'Bank figures not reviewed.')).toBe(true);
    expect(gaps(d, an).some((g) => g.message.startsWith('Cash-flow basis'))).toBe(false);
  });
});

describe('AI evidence checks', () => {
  const source = 'Microsoft Cloud revenue increased 23% to $168.9 billion. We face intense competition across all markets.';
  it('accepts a claim whose quote is in the source and whose numbers are in the quote', () => {
    expect(verifyClaim({ text: 'Microsoft Cloud revenue grew 23% to $168.9 billion.', quote: 'Microsoft Cloud revenue increased 23% to $168.9 billion.' }, source).ok).toBe(true);
  });
  it('rejects a quote that is not in the source', () => {
    const r = verifyClaim({ text: 'Cloud grew fast.', quote: 'Microsoft Cloud revenue increased 31% to $200 billion.' }, source);
    expect(r.ok).toBe(false);
  });
  it('rejects a claim that introduces a number absent from its quote', () => {
    const r = verifyClaim({ text: 'Cloud revenue grew 25%.', quote: 'Microsoft Cloud revenue increased 23% to $168.9 billion.' }, source);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why).toMatch(/25/);
  });
  it('is tolerant of typographic quotes and whitespace', () => {
    expect(verifyClaim({ text: 'Competition is intense.', quote: 'We  face intense   competition across all markets.' }, source).ok).toBe(true);
    expect(numbersIn('$1,234.5 in 2026')).toEqual(['1234.5', '2026']);
  });
  it('finds the body of an item rather than the table of contents entry', () => {
    const doc = `Item 1. Business 3\nItem 1A. Risk Factors 12\n\nItem 1. Business\n${'We make software. '.repeat(200)}\nItem 1A. Risk Factors\n${'Risk. '.repeat(400)}`;
    const s = extractSection(doc, /item\s*1\s*\.?\s*business\b/, /item\s*1a/);
    expect(s).toMatch(/We make software/);
    expect(s!.length).toBeGreaterThan(3000);
  });
});

describe('plan limits and funding source', () => {
  const ds = load('MSFT', { price: 516.17 });
  const draft: Draft = {
    schema: 1, dataset: ds, assumptions: defaultAssumptions(ds), answers: {},
    fit: { book: 'plan', sleeve: 'core', positionPct: 0.03, sector: 'Technology' },
    decision: { choice: 'buy', entryLow: 400, entryHigh: 430, sizePct: 0.03, fundingSource: '', owner: 'Alex', nextReview: '2026-11-05' },
  };
  const pf = (limits: Partial<PortfolioSettings['limits']>, holdings: PortfolioSettings['holdings'] = []): PortfolioSettings => ({
    ...DEFAULT_PORTFOLIO, totalSize: 10_000_000, holdings, limits: { ...DEFAULT_PORTFOLIO.limits, ...limits },
  });
  const etf = {
    id: 'etf', name: 'US index ETF', ticker: 'CSPX', kind: 'etf' as const, sleeve: 'core' as const, value: 2_000_000,
    sector: 'Technology', lookThrough: { MSFT: 0.07 }, note: '',
  };

  it('with no limits set, nothing is assumed and a minor gap says so', () => {
    const f = fitAnalysis(pf({}), draft.fit, 'MSFT', '', null);
    expect(f.limitsSet).toBe(false);
    expect(f.breaches).toEqual([]);
    const g = gaps(draft, analyse(ds, draft.assumptions), f);
    expect(g.find((x) => x.message.includes('Plan limits are not set'))?.severity).toBe('minor');
  });

  it('counts ETF look-through towards the single-company limit', () => {
    // 3% direct + 7% of a R2m ETF (R140,000 = 1.4%) = 4.4% against a 4% limit.
    const f = fitAnalysis(pf({ maxPositionPct: 0.04 }, [etf]), draft.fit, 'MSFT', '', null);
    expect(f.totalExposurePct).toBeCloseTo(0.044, 10);
    expect(f.breaches).toHaveLength(1);
    expect(f.breaches[0]).toMatch(/4\.4%.*4\.0%/);
    const g = gaps(draft, analyse(ds, draft.assumptions), f);
    expect(g.find((x) => x.message.startsWith('Plan limit:'))?.severity).toBe('material');
  });

  it('checks the sector limit using our sector label, not the SEC industry', () => {
    // Technology: R2m ETF + R300k position = 23% against a 20% limit.
    const f = fitAnalysis(pf({ maxSectorPct: 0.2 }, [etf]), draft.fit, 'MSFT', 'Services-Prepackaged Software', null);
    expect(f.sectorLabel).toBe('Technology');
    expect(f.sectorAfterPct).toBeCloseTo(0.23, 10);
    expect(f.breaches[0]).toMatch(/Technology/);
    const within = fitAnalysis(pf({ maxSectorPct: 0.25 }, [etf]), draft.fit, 'MSFT', '', null);
    expect(within.breaches).toEqual([]);
  });

  it('a Buy without a funding source is a material gap', () => {
    const an = analyse(ds, draft.assumptions);
    expect(gaps(draft, an).find((x) => x.message === 'Buy needs a funding source.')?.severity).toBe('material');
    const funded = { ...draft, decision: { ...draft.decision, fundingSource: 'Cash sleeve' } };
    expect(gaps(funded, an).find((x) => x.message === 'Buy needs a funding source.')).toBeUndefined();
  });
});
