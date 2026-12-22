import 'server-only';

// Price alerts: "tell my phone when MSFT reaches $500". Each person sets their own; they
// are private to whoever made them. A scheduled job (POST /api/price-alerts/check, run
// by Cloud Scheduler with the scheduler token) looks up current prices and sends a phone
// notification the first time a target is reached. An alert fires once, then stays on
// the Alerts page as fired until it is re-armed or deleted.

import { alertMessage, reached, type Direction, type PriceAlert } from '../price-alerts';
import { canonTicker, countryOf } from '../ticker';
import { audit, q } from './db';
import { demoMode } from './demo';
import { getListingQuote } from './market';
import { getQuote, isStale } from './price';
import { sendPush, type Push } from './push';
import type { User } from './session';

/** Off in the public demo, which has no owner to notify. */
export const priceAlertsOn = () => !demoMode();

const iso = (v: string | Date | null) => (v ? new Date(v).toISOString() : null);
const num = (v: unknown) => (v == null ? null : Number(v));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toAlert = (r: any): PriceAlert => ({
  id: r.id,
  ticker: r.ticker,
  direction: r.direction,
  target: Number(r.target),
  note: r.note,
  created_by: r.created_by,
  created_at: iso(r.created_at)!,
  triggered_at: iso(r.triggered_at),
  triggered_price: num(r.triggered_price),
  last_checked_at: iso(r.last_checked_at),
  last_price: num(r.last_price),
  currency: r.currency,
  last_error: r.last_error,
});

const COLS = 'id, ticker, direction, target, note, created_by, created_at, triggered_at, triggered_price, last_checked_at, last_price, currency, last_error';

export async function listPriceAlerts(email: string): Promise<PriceAlert[]> {
  const rows = await q(
    `SELECT ${COLS} FROM price_alerts WHERE created_by = $1 AND deleted_at IS NULL
      ORDER BY (triggered_at IS NULL) DESC, COALESCE(triggered_at, created_at) DESC`,
    [email.toLowerCase()],
  );
  return rows.map(toAlert);
}

export class BadAlert extends Error {}

export interface AlertQuote {
  price: number | null;
  currency: string | null;
  /** Why the price can't be used (missing or out of date); null when it can. */
  problem: string | null;
}

/**
 * Current price for an alert. Asks the live quote feed first, for US tickers and home-market
 * listings (VUSA-GB, RHM-DE) alike: the dashboards' price feed may answer with an older saved
 * price while it refreshes, which must not set off an alert.
 */
export async function alertQuote(ticker: string): Promise<AlertQuote> {
  const l = await getListingQuote(ticker).catch((e: Error) => {
    if (countryOf(ticker)) throw e;
    return null;
  });
  if (l) return { price: l.price, currency: l.currency, problem: isStale(l.lastDate ? `${l.lastDate}T23:59:59.000Z` : null) };
  const qt = await getQuote(ticker);
  if (qt.price == null) return { price: null, currency: qt.currency, problem: qt.error ?? 'No price available.' };
  return { price: qt.price, currency: qt.currency, problem: qt.stale ? qt.staleReason ?? 'Price is out of date.' : null };
}

/** The longest adding an alert waits for a price. */
const LOOKUP_MS = 15_000;

/** VUSA means VUSA-GB when that listing is in the portfolio and plain VUSA is not. */
async function heldListing(ticker: string): Promise<string> {
  if (countryOf(ticker)) return ticker;
  const held = (await q<{ ticker: string }>(`SELECT DISTINCT ticker FROM ledger WHERE deleted_at IS NULL AND (ticker = $1 OR ticker LIKE $1 || '-__')`, [ticker])).map((r) => r.ticker);
  return held.length === 1 ? held[0] : ticker;
}

export async function createPriceAlert(
  user: User,
  input: { ticker: string; direction: Direction; target: number; note?: string | null },
  quote: (ticker: string) => Promise<AlertQuote> = alertQuote,
): Promise<PriceAlert> {
  const typed = canonTicker(input.ticker ?? '');
  if (!/^[A-Z0-9&.-]{1,20}$/.test(typed)) throw new BadAlert('Enter a ticker, e.g. MSFT, or VUSA-GB for a London listing.');
  if (!(input.target > 0) || !Number.isFinite(input.target)) throw new BadAlert('Enter a target price above zero.');
  const ticker = await heldListing(typed);
  // A ticker with no price would sit there and never fire, so say so now.
  const now = await Promise.race([
    quote(ticker).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), LOOKUP_MS)),
  ]);
  if (now?.price == null) throw new BadAlert(`No price found for ${ticker}. Check the ticker${countryOf(ticker) ? '' : ' (London listings end in -GB, e.g. VUSA-GB)'}, or try again in a minute.`);
  const id = crypto.randomUUID();
  const note = input.note?.trim().slice(0, 300) || null;
  const [row] = await q(
    `INSERT INTO price_alerts (id, ticker, direction, target, note, created_by, last_checked_at, last_price, currency, last_error)
     VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8, $9) RETURNING ${COLS}`,
    [id, ticker, input.direction, input.target, note, user.email.toLowerCase(), now.price, now.currency, now.problem],
  );
  await audit(user.email, 'price-alert.create', null, { id, ticker, direction: input.direction, target: input.target });
  return toAlert(row);
}

export async function deletePriceAlert(user: User, id: string): Promise<boolean> {
  const r = await q(`UPDATE price_alerts SET deleted_at = now() WHERE id = $1 AND created_by = $2 AND deleted_at IS NULL RETURNING id`, [id, user.email.toLowerCase()]);
  if (r.length) await audit(user.email, 'price-alert.delete', null, { id });
  return r.length > 0;
}

/** Sets a fired alert watching again, optionally at a new target. */
export async function rearmPriceAlert(user: User, id: string, target?: number): Promise<PriceAlert | null> {
  if (target !== undefined && !(target > 0 && Number.isFinite(target))) throw new BadAlert('Enter a target price above zero.');
  const [row] = await q(
    `UPDATE price_alerts SET triggered_at = NULL, triggered_price = NULL, last_error = NULL, target = COALESCE($3, target)
      WHERE id = $1 AND created_by = $2 AND deleted_at IS NULL RETURNING ${COLS}`,
    [id, user.email.toLowerCase(), target ?? null],
  );
  if (row) await audit(user.email, 'price-alert.rearm', null, { id, target: Number(row.target) });
  return row ? toAlert(row) : null;
}

export interface CheckResult {
  checked: number;
  fired: { id: string; ticker: string; price: number }[];
  errors: { id: string; ticker: string; error: string }[];
}

export interface CheckDeps {
  quote?: (ticker: string) => Promise<AlertQuote>;
  push?: (email: string, p: Push) => Promise<unknown>;
}

/** Looks up every watching alert's price and notifies the owner of each one that has reached its target. */
export async function checkPriceAlerts(deps: CheckDeps = {}): Promise<CheckResult> {
  const quote = deps.quote ?? alertQuote;
  const push = deps.push ?? sendPush;

  const watching = (await q(`SELECT ${COLS} FROM price_alerts WHERE triggered_at IS NULL AND deleted_at IS NULL`)).map(toAlert);
  const result: CheckResult = { checked: watching.length, fired: [], errors: [] };
  const quotes = new Map<string, AlertQuote>();
  const tickers = [...new Set(watching.map((a) => a.ticker))];
  for (let i = 0; i < tickers.length; i += 4)
    await Promise.all(tickers.slice(i, i + 4).map(async (t) => quotes.set(t, await quote(t).catch((e: Error) => ({ price: null, currency: null, problem: e.message || 'No price available.' })))));

  for (const a of watching) {
    const qt = quotes.get(a.ticker)!;
    const problem = qt.problem ?? (qt.price == null ? 'No price available.' : null);
    if (problem) {
      await q(`UPDATE price_alerts SET last_checked_at = now(), last_error = $2 WHERE id = $1`, [a.id, problem]);
      result.errors.push({ id: a.id, ticker: a.ticker, error: problem });
      continue;
    }
    const price = qt.price!;
    if (!reached(a.direction, a.target, price)) {
      await q(`UPDATE price_alerts SET last_checked_at = now(), last_price = $2, currency = $3, last_error = NULL WHERE id = $1`, [a.id, price, qt.currency]);
      continue;
    }
    // Claim the alert first so two overlapping runs cannot both notify.
    const claimed = await q(
      `UPDATE price_alerts SET triggered_at = now(), triggered_price = $2, last_checked_at = now(), last_price = $2, currency = $3, last_error = NULL
        WHERE id = $1 AND triggered_at IS NULL AND deleted_at IS NULL RETURNING id`,
      [a.id, price, qt.currency],
    );
    if (!claimed.length) continue;
    const msg = alertMessage(a, price, qt.currency);
    try {
      await push(a.created_by, { ...msg, url: '/alerts', urgent: true });
      await audit('system', 'price-alert.fire', null, { id: a.id, ticker: a.ticker, target: a.target, price, to: a.created_by });
      result.fired.push({ id: a.id, ticker: a.ticker, price });
    } catch (e) {
      // Not delivered: put it back so the next run tries again.
      const error = `Phone notification failed: ${(e as Error).message}`;
      await q(`UPDATE price_alerts SET triggered_at = NULL, triggered_price = NULL, last_error = $2 WHERE id = $1`, [a.id, error]);
      result.errors.push({ id: a.id, ticker: a.ticker, error });
    }
  }
  return result;
}
