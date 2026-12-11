// Shared types for the portfolio: the money record and what we know about each holding.
// Plain data only: safe to import on client and server.

/** The Desk has one real portfolio, the broker account. */
export type BookId = 'main';
export const BOOK: BookId = 'main';

export type EntryKind = 'deposit' | 'withdrawal' | 'buy' | 'sell' | 'dividend' | 'interest' | 'fee' | 'split';

/**
 * One line of the money record, as the broker shows it.
 * `amount` is the cash effect in the account's currency: negative for money out (buys,
 * fees, withdrawals), positive for money in. For a buy it is everything charged, fees included.
 * `price` is per share in `currency`. When `currency` is the account's currency, the gap
 * between `amount` and qty × price is the trading cost.
 * For a split, `qty` is the ratio (2 = two-for-one) and `amount` is 0.
 */
export interface LedgerEntry {
  id: string;
  date: string; // YYYY-MM-DD
  account: string;
  kind: EntryKind;
  ticker?: string | null;
  qty?: number | null;
  price?: number | null;
  currency?: string | null;
  amount: number;
  note?: string | null;
  createdBy?: string | null;
  createdAt?: string | null;
  /** The broker's reference, for lines synced from the broker. */
  extId?: string | null;
}

export type Bucket = 'core' | 'opportunistic';

/** What we know about a holding beyond the numbers. The notes are written on the Desk. */
export interface HoldingMeta {
  ticker: string;
  name: string;
  /** Plain words for what it is. */
  what: string;
  account: string;
  bucket: Bucket;
  /** Target share of the whole portfolio, 0.03 = 3%. 0 when there is none. */
  target: number;
  /** Why we own it, one or two sentences. */
  why: string;
  /** When we would stop and think about selling. */
  trigger: string;
  /** What to look at when it reports results. */
  watch: string;
  /** What we do after results. */
  plan: string;
  /** Yahoo symbol, if different from the ticker. */
  yahoo?: string;
  /** Nasdaq asset class for its price API: stocks or etf. Null if not listed in the US. */
  nasdaq?: 'stocks' | 'etf' | null;
  /** Currency the price is quoted in (GBX for London pence). */
  currency?: string;
  /** Whether the company reports quarterly results (funds don't). */
  reports: boolean;
}

/** The notes a person can edit on a holding. */
export type HoldingNotes = Pick<HoldingMeta, 'bucket' | 'target' | 'why' | 'trigger' | 'watch' | 'plan'>;

export interface BookRules {
  /** Warn when a holding is this far below what we paid. 0.10 = 10%. */
  dropAlert: number;
  /** Flag a holding when it grows to this multiple of its target. */
  trimAt: number;
  /** Least cash to keep, as a share of the portfolio. */
  cashFloor: number;
  /** Most a single company may be, as a share of the portfolio, when we buy. */
  maxSingle: number;
  /** Smallest trade worth placing, in the account's currency. */
  minTrade: number;
}

export const DEFAULT_RULES: BookRules = { dropAlert: 0.15, trimAt: 1.5, cashFloor: 0.02, maxSingle: 0.1, minTrade: 100 };
