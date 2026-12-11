import { describe, expect, it } from 'vitest';
import { latestHoldings, monthlyTrades, parseTrades, sameName, titleName, tradeKind } from '@/lib/people';

describe('insider trades', () => {
  const rows = [
    { insider: 'HUANG JEN HSUN', relation: 'Officer', lastDate: '9/17/2026', transactionType: 'Disposition (Non Open Market)', sharesTraded: '438,000', lastPrice: '$0.00', sharesHeld: '741,420,494' },
    { insider: 'STEVENS MARK A', relation: 'Director', lastDate: '9/18/2026', transactionType: 'Sell', sharesTraded: '1,366,000', lastPrice: '$219.72', sharesHeld: '15,988,281' },
    { insider: 'STEVENS MARK A', relation: 'Director', lastDate: '9/04/2026', transactionType: 'Sell', sharesTraded: '622,239', lastPrice: '$230.40', sharesHeld: '17,354,281' },
    { insider: 'MELAMUD MARCELO', relation: 'Officer', lastDate: '6/11/2026', transactionType: 'Buy', sharesTraded: '125', lastPrice: '$1,604.62', sharesHeld: '237' },
  ];
  const trades = parseTrades(rows);

  it('reads Nasdaq rows: dates, names first-name first, buy, sell or other', () => {
    expect(trades[1]).toMatchObject({ date: '2026-09-18', name: 'Mark A Stevens', kind: 'sell', shares: 1_366_000, price: 219.72 });
    expect(trades[1].value).toBeCloseTo(300_137_520, 0);
    expect(trades[0]).toMatchObject({ kind: 'other', price: null, value: null });
    expect(tradeKind('Automatic Sell')).toBe('sell');
    expect(tradeKind('Acquisition (Non Open Market)')).toBe('other');
  });

  it('keeps each insider’s latest holding', () => {
    const h = latestHoldings(trades);
    expect(h.find((x) => x.name === 'Mark A Stevens')?.held).toBe(15_988_281);
    expect(h).toHaveLength(3);
  });

  it('adds up buying and selling by month', () => {
    const m = monthlyTrades(trades, 6, '2026-10-15');
    expect(m.map((x) => x.month)).toEqual(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
    expect(m[4].sells).toBe(2);
    expect(m[1].bought).toBeCloseTo(200_577.5, 1);
    expect(m[4].buys).toBe(0); // the share award is not a trade
  });

  it('matches names spelt differently', () => {
    expect(titleName('HUANG JEN HSUN')).toBe('Jen Hsun Huang');
    expect(sameName('Jen-Hsun Huang', 'Jen Hsun Huang')).toBe(true);
    expect(sameName('Martín de los Santos', 'Martin De Los Santos')).toBe(true);
    expect(sameName('Marcos Galperin', 'Nicolás Galperin')).toBe(false);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { assembleDataset } from '@/lib/server/build';
import { analyse, defaultAssumptions } from '@/lib/calc/analysis';
import { buildInsight } from '@/lib/calc/insight';
import type { CompanyFacts } from '@/lib/server/xbrl';
import type { Submissions } from '@/lib/server/sec';

describe('Spidergram and fair value', () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
  const subs = read('AAPL.submissions.json') as Submissions;
  const ds = assembleDataset({
    ticker: 'AAPL', match: { name: subs.name, ticker: 'AAPL' }, cik: Number(subs.cik), subs, facts: read('AAPL.facts.json') as CompanyFacts,
    price: { price: 200, currency: 'USD', asOf: '2026-09-25T20:00:00.000Z', provider: 'test', providerNote: '', exchange: 'TEST', stale: false, staleReason: null, fetchedAt: '2026-09-27T12:00:00.000Z', error: null, splits: [] },
    now: Date.parse('2026-09-27T12:00:00Z'),
  });
  const an = analyse(ds, defaultAssumptions(ds));
  const ins = buildInsight({ ds, an, pe: 30, fwdPe: 25, consensus: 'Buy', target: 250, yieldPct: 0.5 });

  it('has five axes of six checks, each scored by the checks it passes', () => {
    expect(ins.axes.map((a) => a.key)).toEqual(['value', 'future', 'past', 'health', 'dividends']);
    for (const a of ins.axes) {
      expect(a.checks).toHaveLength(6);
      expect(a.score).toBe(a.checks.filter((c) => c.pass).length);
    }
    const future = ins.axes.find((a) => a.key === 'future')!;
    expect(future.checks[0]).toMatchObject({ pass: true }); // 30 ÷ 25 − 1 = 20% growth expected
    expect(future.checks[1]).toMatchObject({ pass: true });
    expect(future.checks[2]).toMatchObject({ pass: false }); // not over 20%
  });

  it('values the shares from three years of free cash flow and says how', () => {
    expect(ins.fair).not.toBeNull();
    const f = ins.fair!;
    expect(f.fairValue).toBeGreaterThan(0);
    expect(f.gap).toBeCloseTo(200 / f.fairValue - 1, 10);
    expect(f.verdict).toBe(f.gap <= -0.2 ? 'undervalued' : f.gap >= 0.2 ? 'overvalued' : 'about right');
    expect(f.assumptions[0].label).toMatch(/average of FY\d{4}, FY\d{4}, FY\d{4}/);
    expect(f.assumptions[1].value).toBe('20.0%');
    expect(f.target).toBe(250);
  });
});

import { actionTone, rulesFromText } from '@/lib/plans';
import { seededPlan } from '@/lib/server/plans';

describe('results plans', () => {
  it('turns our written holding plans into rules', () => {
    expect(rulesFromText('Above 15%: hold. Below 15% for a second consecutive quarter: review within one week.')).toEqual([
      { action: 'Hold', when: 'Above 15%: hold.' },
      { action: 'Review', when: 'Below 15% for a second consecutive quarter: review within one week.' },
    ]);
    expect(rulesFromText('Below 14%: averaging down is an option, within the 10% cap. Above 14%: no adds, review within one week.').map((r) => r.action)).toEqual(['Buy', 'Review']);
  });

  it('starts a plan from a holding’s notes, and none for a fund', () => {
    const base = { ticker: 'ETN', name: 'Eaton', what: '', account: 'T212', bucket: 'opportunistic' as const, target: 0.05, why: 'Grid.', yahoo: undefined, nasdaq: 'stocks' as const, reports: true };
    const etn = seededPlan('ETN', { ...base, trigger: 'Orders fall two quarters running.', watch: 'Data-centre order growth; margins.', plan: 'Above 15%: hold. Below 15%: review within one week.' })!;
    expect(etn.draft).toBe(true);
    expect(etn.lookFor[0]).toMatch(/Data-centre order growth/);
    expect(etn.rules.at(-1)?.action).toBe('Review');
    expect(seededPlan('VT', { ...base, ticker: 'VT', reports: false, trigger: '', watch: 'x', plan: '' })).toBeNull(); // a fund has no results
    expect(seededPlan('XYZ')).toBeNull();
  });

  it('colours actions', () => {
    expect(actionTone('Buy')).toBe('good');
    expect(actionTone('Discuss selling')).toBe('bad');
    expect(actionTone('Review')).toBe('caution');
  });
});

import { slugOf } from '@/lib/server/companies';

describe('short watchlist links', () => {
  it('turns a list name into a short web address', () => {
    expect(slugOf('AI ideas (mine)')).toBe('ai-ideas-mine');
    expect(slugOf('Interesting stuff')).toBe('interesting-stuff');
    expect(slugOf('Café & Co')).toBe('cafe-and-co');
    expect(slugOf('!!!')).toBe('list');
  });
});

import { discountRate, impliedGrowth, modelValue } from '@/lib/calc/insight';
import { consensusOf, tvSymbols } from '@/lib/server/tradingview';

describe('fair value v2', () => {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8'));
  const subs = read('AAPL.submissions.json') as Submissions;
  const mk = (price: number) => {
    const ds = assembleDataset({
      ticker: 'AAPL', match: { name: subs.name, ticker: 'AAPL' }, cik: Number(subs.cik), subs, facts: read('AAPL.facts.json') as CompanyFacts,
      price: { price, currency: 'USD', asOf: '2026-09-25T20:00:00.000Z', provider: 'test', providerNote: '', exchange: 'TEST', stale: false, staleReason: null, fetchedAt: '2026-09-27T12:00:00.000Z', error: null, splits: [] },
      now: Date.parse('2026-09-27T12:00:00Z'),
    });
    return { ds, an: analyse(ds, defaultAssumptions(ds)) };
  };

  it('sets the discount rate from beta, damped and kept in range', () => {
    expect(discountRate(null).rate).toBe(0.09);
    expect(discountRate(1).rate).toBe(0.0875); // 4.2% + 1.0 × 4.5% = 8.7%, to the nearest quarter point
    expect(discountRate(3).rate).toBe(discountRate(1.45).rate); // capped at 1.3 after damping
    expect(discountRate(0.1).rate).toBe(0.0725); // floored at 0.7: 7.35%, to the nearest quarter point
    expect(discountRate(1.9).from).toMatch(/beta 1\.90/);
  });

  it('prefers the revenue forecast for growth, gives a range and what the price implies', () => {
    const { ds, an } = mk(200);
    const f = buildInsight({ ds, an, pe: 30, fwdPe: 25, consensus: 'Buy', target: 250, yieldPct: 0.5, beta: 1.2, revenueGrowthNext: 0.08 }).fair!;
    expect(f.inputs.growth).toBeCloseTo(0.08, 6);
    expect(f.inputs.terminal).toBe(0.03);
    expect(f.inputs.discount).toBe(discountRate(1.2).rate);
    expect(f.low!).toBeLessThan(f.fairValue);
    expect(f.high!).toBeGreaterThan(f.fairValue);
    expect(modelValue(f.inputs)).toBeCloseTo(f.fairValue, 6);
    // The implied growth, fed back in, gives the price.
    expect(modelValue({ ...f.inputs, growth: f.implied! })).toBeCloseTo(200, 0);
    expect(impliedGrowth({ ...f.inputs, price: f.fairValue })).toBeCloseTo(0.08, 3);
  });

  it("won't headline a number miles from the price, and flags a big gap", () => {
    const cheap = mk(1).ds, cheapAn = mk(1).an;
    const nofit = buildInsight({ ds: cheap, an: cheapAn, pe: null, fwdPe: null, consensus: null, target: null, yieldPct: null }).fair!;
    expect(nofit.verdict).toBe('nofit');
    expect(nofit.notes.join(' ')).toMatch(/doesn't fit/);
    const { ds, an } = mk(200);
    const base = buildInsight({ ds, an, pe: null, fwdPe: null, consensus: null, target: null, yieldPct: null }).fair!;
    const { ds: d2, an: a2 } = mk(base.fairValue * 2.4);
    const far = buildInsight({ ds: d2, an: a2, pe: null, fwdPe: null, consensus: null, target: null, yieldPct: null }).fair!;
    expect(far.verdict).toBe('disagree');
    expect(far.notes.join(' ')).toMatch(/long way from/);
  });

  it('maps tickers and analyst marks for TradingView', () => {
    expect(tvSymbols('0700-HK')).toEqual(['HKEX:700']);
    expect(tvSymbols('FSR-ZA')[0]).toMatch(/^JSE:FSR$/);
    expect(tvSymbols('AMZN')).toContain('NASDAQ:AMZN');
    expect(consensusOf(1.14)).toBe('Strong Buy');
    expect(consensusOf(2.6)).toBe('Hold');
    expect(consensusOf(null)).toBeNull();
  });
});
