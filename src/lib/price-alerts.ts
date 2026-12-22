// Price alerts: shared types and the pure rules (no database or network), so the
// browser and the tests can use them.

export type Direction = 'above' | 'below';

export interface PriceAlert {
  id: string;
  ticker: string;
  direction: Direction;
  target: number;
  note: string | null;
  created_by: string;
  created_at: string;
  /** When the alert fired; null while it is still watching. */
  triggered_at: string | null;
  triggered_price: number | null;
  last_checked_at: string | null;
  last_price: number | null;
  /** Currency the price feed quotes in, which the target is compared with (pounds, not pence). */
  currency: string | null;
  last_error: string | null;
}

/** True when the price has reached the target: at or above for "above", at or below for "below". */
export function reached(direction: Direction, target: number, price: number | null | undefined): boolean {
  if (price == null || !Number.isFinite(price) || !Number.isFinite(target)) return false;
  return direction === 'above' ? price >= target : price <= target;
}

const SIGN: Record<string, string> = { USD: '$', GBP: '£' };
export const money = (n: number, currency: string | null) => `${SIGN[currency ?? 'USD'] ?? `${currency} `}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The phone notification for a fired alert. */
export function alertMessage(a: Pick<PriceAlert, 'ticker' | 'direction' | 'target' | 'note'>, price: number, currency: string | null) {
  const verb = a.direction === 'above' ? 'is at or above' : 'is at or below';
  return {
    title: `${a.ticker} ${verb} ${money(a.target, currency)}`,
    body: [`Last price ${money(price, currency)} (delayed up to about 15 minutes).`, a.note?.trim() || null].filter(Boolean).join('\n'),
  };
}
