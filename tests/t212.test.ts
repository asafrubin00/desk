import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { deskTicker, dividendLine, orderLine, transactionLine } from '@/lib/server/t212';
import { liveFitAnalysis } from '@/lib/assessment';

describe('Trading 212 tickers', () => {
  it('writes US shares plainly and home listings with a country suffix', () => {
    expect(deskTicker('AAPL_US_EQ')).toBe('AAPL');
    expect(deskTicker('BRK_B_US_EQ')).toBe('BRK.B');
    expect(deskTicker('VUSAl_EQ')).toBe('VUSA-GB');
    expect(deskTicker('SAPd_EQ')).toBe('SAP-DE');
    expect(deskTicker('SHOP_CA_EQ')).toBe('SHOP-CA');
  });
});

describe('Trading 212 history as money-record lines', () => {
  it('turns a buy into cash out in the account currency, with the costs visible', () => {
    const l = orderLine(
      {
        order: { id: 1, ticker: 'MSFT_US_EQ', side: 'BUY', status: 'FILLED', instrument: { currency: 'USD', name: 'Microsoft' } },
        fill: { id: 99, filledAt: '2026-03-02T14:31:00Z', price: 400, quantity: 2, type: 'TRADE', walletImpact: { currency: 'GBP', netValue: 632.95, taxes: [{ name: 'CURRENCY_CONVERSION_FEE', quantity: 0.95, currency: 'GBP' }] } },
      },
      'GBP',
    )!;
    expect(l).toMatchObject({ extId: 't212:fill:99', date: '2026-03-02', kind: 'buy', ticker: 'MSFT', qty: 2, currency: 'GBP', amount: -632.95 });
    expect(l.price).toBeCloseTo(316, 6); // (632.95 − 0.95) / 2: the gap to the cash is the cost
    expect(l.note).toContain('400 USD');
  });

  it('turns a sale into cash in', () => {
    const l = orderLine({ order: { ticker: 'VUSAl_EQ', side: 'SELL', instrument: { currency: 'GBP' } }, fill: { id: 5, filledAt: '2026-04-01T09:00:00Z', price: 90, quantity: 10, walletImpact: { netValue: 900 } } }, 'GBP')!;
    expect(l).toMatchObject({ kind: 'sell', ticker: 'VUSA-GB', amount: 900, price: 90 });
  });

  it('skips an order that never filled', () => {
    expect(orderLine({ order: { ticker: 'X_US_EQ', side: 'BUY' } }, 'GBP')).toBeNull();
  });

  it('reads dividends and cash movements with the right signs', () => {
    expect(dividendLine({ reference: 'd1', paidOn: '2026-05-10T00:00:00Z', ticker: 'MSFT_US_EQ', amount: 1.23, currency: 'GBP', quantity: 2 })).toMatchObject({ kind: 'dividend', ticker: 'MSFT', amount: 1.23 });
    expect(transactionLine({ reference: 't1', dateTime: '2026-01-05T10:00:00Z', type: 'DEPOSIT', amount: 1000, currency: 'GBP' })).toMatchObject({ kind: 'deposit', amount: 1000 });
    expect(transactionLine({ reference: 't2', dateTime: '2026-01-06T10:00:00Z', type: 'WITHDRAW', amount: -200, currency: 'GBP' })).toMatchObject({ kind: 'withdrawal', amount: -200 });
    expect(transactionLine({ reference: 't3', dateTime: '2026-02-01T10:00:00Z', type: 'INTEREST_ON_FREE_CASH', amount: 1.5 })).toMatchObject({ kind: 'interest', amount: 1.5 });
    expect(transactionLine({ reference: 't4', dateTime: '2026-02-01T10:00:00Z', type: 'TRANSFER', amount: -50 })).toMatchObject({ kind: 'withdrawal', amount: -50 });
  });
});

describe('sizing against the live portfolio', () => {
  const ctx = { asOf: '2026-12-01T00:00:00Z', currency: 'GBP', total: 10_000, cash: 1_000, holdings: [{ ticker: 'MSFT', value: 800 }], rules: { maxSingle: 0.1, minTrade: 100, cashFloor: 0.02 } };
  it('flags a position above the single-company cap and a trade below the minimum', () => {
    const f = liveFitAnalysis(ctx, { sleeve: null, positionPct: 0.05 }, 'MSFT', null, 0.5);
    expect(f.live?.shareAfter).toBeCloseTo(0.13, 10);
    expect(f.breaches[0]).toMatch(/13\.0%.*10\.0%/);
    const small = liveFitAnalysis(ctx, { sleeve: null, positionPct: 0.005 }, 'AAPL', null, 0.5);
    expect(small.breaches.join(' ')).toMatch(/smallest trade/);
  });
  it('notes when paying from cash would break the floor', () => {
    const f = liveFitAnalysis(ctx, { sleeve: null, positionPct: 0.09 }, 'AAPL', null, 0.5);
    expect(f.notes.join(' ')).toMatch(/below the 2\.0% floor/);
  });
});
