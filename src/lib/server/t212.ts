import 'server-only';

// Trading 212: the broker account behind the Desk's portfolio.
//
// Uses Trading 212's public API with a key that only has read permissions, so nothing here
// can place or cancel an order. Trades, dividends and cash movements are copied into the
// money record (each with Trading 212's own reference, so a line is never added twice);
// the account summary and open positions are kept as a snapshot to check the record against.
//
// Docs: https://docs.trading212.com. Rate limits are tight (history: 20 calls a minute;
// positions: 1 a second; summary: 1 every 5 seconds), so a sync pages slowly.

import { BOOK, type EntryKind, type LedgerEntry } from '../books/types';
import { canonTicker } from '../ticker';
import { cacheGet, cacheSet, q } from './db';
import { getQuote } from './price';

export const ACCOUNT = 'T212';

export function t212Configured(): boolean {
  return !!process.env.T212_API_KEY;
}

function base(): string {
  return process.env.T212_ENV === 'demo' ? 'https://demo.trading212.com' : 'https://live.trading212.com';
}

function authHeader(): string {
  const key = process.env.T212_API_KEY ?? '';
  const secret = process.env.T212_API_SECRET;
  return secret ? `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}` : key;
}

export class T212Error extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get<T>(path: string, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    const res = await fetch(`${base()}${path}`, { headers: { Authorization: authHeader(), Accept: 'application/json' }, cache: 'no-store' });
    if (res.ok) return (await res.json()) as T;
    if (res.status === 429 && i < tries) {
      const wait = Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now();
      await sleep(Math.min(Math.max(wait, 5000), 65_000));
      continue;
    }
    if (res.status === 401) throw new T212Error('Trading 212 refused the API key. Check the key and secret in Secret Manager.', res.status);
    if (res.status === 403) {
      const need = path.includes('/history/orders') ? 'History - Orders' : path.includes('/history/dividends') ? 'History - Dividends' : path.includes('/history/transactions') ? 'History - Transactions' : path.includes('/positions') ? 'Portfolio' : 'Account data';
      throw new T212Error(`The Trading 212 key doesn’t have the “${need}” permission. Make a new read-only key with it switched on.`, res.status);
    }
    throw new T212Error(`Trading 212 answered ${res.status} for ${path.split('?')[0]}.`, res.status);
  }
}

// ---------------- what the API returns (only the fields we use) ----------------

interface Instrument { currency?: string; isin?: string; name?: string; ticker?: string }
interface Tax { name?: string; quantity?: number; currency?: string }
export interface HistoricalOrder {
  order?: { id?: number; ticker?: string; side?: 'BUY' | 'SELL'; status?: string; instrument?: Instrument; currency?: string };
  fill?: {
    id?: number; filledAt?: string; price?: number; quantity?: number; type?: string;
    walletImpact?: { currency?: string; netValue?: number; fxRate?: number; taxes?: Tax[] };
  };
}
export interface DividendItem { amount?: number; currency?: string; paidOn?: string; reference?: string; ticker?: string; quantity?: number; instrument?: Instrument; type?: string }
export interface TransactionItem { amount?: number; currency?: string; dateTime?: string; reference?: string; type?: string }
interface Page<T> { items?: T[]; nextPagePath?: string | null }
interface Summary {
  currency?: string; totalValue?: number;
  cash?: { availableToTrade?: number; inPies?: number; reservedForOrders?: number };
  investments?: { currentValue?: number; totalCost?: number; realizedProfitLoss?: number; unrealizedProfitLoss?: number };
}
interface ApiPosition {
  quantity?: number; averagePricePaid?: number; currentPrice?: number; instrument?: Instrument;
  walletImpact?: { currency?: string; currentValue?: number; totalCost?: number; unrealizedProfitLoss?: number };
}

// ---------------- tickers ----------------

// Trading 212 writes a US share as AAPL_US_EQ and a home-market listing with a lower-case
// exchange letter: VUSAl_EQ (London), SAPd_EQ (Xetra). The Desk writes those VUSA-GB and SAP-DE.
// Trading 212 keeps a company's original code when it changes symbol (Hims & Hers is still
// OAC_US_EQ, Nebius YNDX_US_EQ, Meta FB_US_EQ), so the current symbol comes from its
// instrument list ("shortName") when we have it. ("s" is a second London line, in dollars.)
const EXCHANGE: Record<string, string> = { l: 'GB', s: 'GB', d: 'DE', p: 'FR', a: 'NL', e: 'ES', m: 'IT' };

export function deskTicker(t212: string, shortName?: string | null): string {
  const sym = (fallback: string) => (shortName ? shortName : fallback);
  const us = t212.match(/^(.+)_US_EQ$/);
  if (us) return canonTicker(sym(us[1].replace(/_/g, '.')));
  const ca = t212.match(/^(.+)_CA_EQ$/);
  if (ca) return `${sym(ca[1]).toUpperCase()}-CA`;
  const home = t212.match(/^([A-Z0-9.]+)([a-z])_EQ$/);
  if (home && EXCHANGE[home[2]]) return `${sym(home[1].replace(/\.$/, ''))}-${EXCHANGE[home[2]]}`;
  return sym(t212.replace(/_EQ$/, '')).toUpperCase();
}

/** Trading 212's instrument list, reduced to code -> [current symbol, type]. Fetched at most weekly (it's rate-limited and large). */
async function instrumentList(): Promise<Record<string, [string, string]>> {
  const KEY = 'book:t212:instruments-list';
  const hit = await cacheGet<Record<string, [string, string]>>(KEY, 7 * 86_400_000).catch(() => null);
  if (hit?.value) return hit.value;
  try {
    const list = await get<{ ticker?: string; shortName?: string; type?: string }[]>('/api/v0/equity/metadata/instruments');
    const map: Record<string, [string, string]> = {};
    for (const i of list) if (i.ticker && i.shortName) map[i.ticker] = [i.shortName, i.type ?? ''];
    await cacheSet(KEY, map);
    return map;
  } catch {
    return hit?.value ?? {};
  }
}

export interface InstrumentInfo {
  t212: string;
  ticker: string;
  name: string;
  currency: string;
  isin: string | null;
  /** STOCK, ETF... from Trading 212. */
  type?: string;
}

// ---------------- turning history into money-record lines ----------------

const day = (iso: string | undefined) => (iso ?? '').slice(0, 10);
const abs = (n: number | undefined) => Math.abs(Number(n ?? 0));
const r2 = (n: number) => Math.round(n * 100) / 100;

export type SyncLine = Omit<LedgerEntry, 'id'> & { extId: string };

/**
 * A filled order as a money-record line, in the account's currency.
 * The price is stored in the account's currency too (cash paid less trading costs, per share),
 * so the record shows the costs; the instrument-currency price goes in the note.
 */
export function orderLine(o: HistoricalOrder, accountCurrency: string, toDesk: (t212: string) => string = deskTicker): SyncLine | null {
  const f = o.fill;
  if (!f || !o.order || !f.quantity || !f.filledAt) return null;
  const t212 = o.order.ticker ?? o.order.instrument?.ticker;
  if (!t212) return null;
  const buy = o.order.side !== 'SELL';
  const net = abs(f.walletImpact?.netValue);
  const costs = (f.walletImpact?.taxes ?? []).reduce((a, t) => a + abs(t.quantity), 0);
  const qty = abs(f.quantity);
  const ccy = o.order.instrument?.currency ?? o.order.currency ?? '';
  const kind: EntryKind = buy ? 'buy' : 'sell';
  const tradeType = f.type && f.type !== 'TRADE' ? ` (${f.type.toLowerCase().replace(/_/g, ' ')})` : '';
  return {
    extId: `t212:fill:${f.id ?? o.order.id}`,
    date: day(f.filledAt),
    account: ACCOUNT,
    kind,
    ticker: toDesk(t212),
    qty,
    price: qty > 0 && net > 0 ? Math.round(((buy ? net - costs : net + costs) / qty) * 1e4) / 1e4 : null,
    currency: accountCurrency,
    amount: r2(buy ? -net : net),
    note: `${buy ? 'Bought' : 'Sold'} at ${f.price ?? '?'} ${ccy}${costs ? `; costs ${r2(costs)} ${accountCurrency}` : ''}${tradeType}`,
  };
}

export function dividendLine(d: DividendItem, toDesk: (t212: string) => string = deskTicker): SyncLine | null {
  if (!d.reference || !d.paidOn || !d.ticker) return null;
  return {
    extId: `t212:div:${d.reference}`,
    date: day(d.paidOn),
    account: ACCOUNT,
    kind: 'dividend',
    ticker: toDesk(d.ticker),
    qty: d.quantity ?? null,
    price: null,
    currency: d.currency ?? null,
    amount: r2(Number(d.amount ?? 0)),
    note: d.type && d.type !== 'ORDINARY' ? d.type.toLowerCase().replace(/_/g, ' ') : null,
  };
}

const TX_KIND: Record<string, EntryKind> = {
  DEPOSIT: 'deposit', WITHDRAW: 'withdrawal', FEE: 'fee', INTEREST_ON_FREE_CASH: 'interest', LENDING_INTEREST: 'interest',
};

export function transactionLine(t: TransactionItem): SyncLine | null {
  if (!t.reference || !t.dateTime || !t.type) return null;
  const amt = Number(t.amount ?? 0);
  const kind: EntryKind = t.type === 'TRANSFER' ? (amt >= 0 ? 'deposit' : 'withdrawal') : TX_KIND[t.type];
  if (!kind) return null;
  const out = kind === 'withdrawal' || kind === 'fee';
  return {
    extId: `t212:tx:${t.reference}`,
    date: day(t.dateTime),
    account: ACCOUNT,
    kind,
    ticker: null,
    qty: null,
    price: null,
    currency: t.currency ?? null,
    amount: r2(out ? -abs(amt) : abs(amt)),
    note: t.type === 'TRANSFER' ? 'Transfer' : t.type === 'LENDING_INTEREST' ? 'Share lending interest' : null,
  };
}

// ---------------- the account snapshot ----------------

export interface PositionSnapshot {
  ticker: string;
  t212: string;
  name: string;
  qty: number;
  /** Latest price in the instrument's currency. */
  price: number | null;
  currency: string;
  /** In the account's currency. */
  value: number | null;
  cost: number | null;
}

export interface AccountSnapshot {
  currency: string;
  totalValue: number | null;
  cash: number | null;
  invested: number | null;
  positions: PositionSnapshot[];
  syncedAt: string;
}

export interface SyncState {
  lastAt: string | null;
  lastOk: string | null;
  error: string | null;
  added: number;
}

const SNAPSHOT_KEY = `book:${BOOK}:t212:snapshot`;
const STATE_KEY = `book:${BOOK}:t212:state`;
const INSTRUMENTS_KEY = 'book:instruments';

export async function getSnapshot(): Promise<AccountSnapshot | null> {
  return (await cacheGet<AccountSnapshot>(SNAPSHOT_KEY, Infinity).catch(() => null))?.value ?? null;
}

export async function getSyncState(): Promise<SyncState> {
  const rows = await q<{ value: SyncState }>('SELECT value FROM settings WHERE key = $1', [STATE_KEY]).catch(() => []);
  return rows[0]?.value ?? { lastAt: null, lastOk: null, error: null, added: 0 };
}

async function setSyncState(s: SyncState) {
  await q(
    `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, 'sync')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'sync'`,
    [STATE_KEY, JSON.stringify(s)],
  );
}

/** Names and currencies of instruments seen in the account, by Desk ticker. */
export async function getInstruments(): Promise<Record<string, InstrumentInfo>> {
  const rows = await q<{ value: Record<string, InstrumentInfo> }>('SELECT value FROM settings WHERE key = $1', [INSTRUMENTS_KEY]).catch(() => []);
  return rows[0]?.value ?? {};
}

async function saveInstruments(map: Record<string, InstrumentInfo>) {
  await q(
    `INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, 'sync')
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = 'sync'`,
    [INSTRUMENTS_KEY, JSON.stringify(map)],
  );
}

// ---------------- sync ----------------

async function knownRefs(): Promise<Set<string>> {
  const rows = await q<{ ext_id: string }>(`SELECT ext_id FROM ledger WHERE book = $1 AND ext_id LIKE 't212:%'`, [BOOK]);
  return new Set(rows.map((r) => r.ext_id));
}

/** Pages back through a history list until a page holds nothing new. */
async function pages<T>(first: string, isKnown: (item: T) => boolean, onItem: (item: T) => void) {
  let path: string | null | undefined = first;
  let n = 0;
  while (path && n < 200) {
    if (n > 0) await sleep(3100);
    const page: Page<T> = await get<Page<T>>(path);
    const items = page.items ?? [];
    items.forEach(onItem);
    if (!items.length || items.every(isKnown)) break;
    path = page.nextPagePath;
    n++;
  }
}

let running: Promise<SyncState> | null = null;

/** Copies new trades, dividends and cash movements into the money record and refreshes the snapshot. */
export function syncT212(): Promise<SyncState> {
  if (!running) running = doSync().finally(() => (running = null));
  return running;
}

async function doSync(): Promise<SyncState> {
  const prev = await getSyncState();
  const at = new Date().toISOString();
  try {
    if (!t212Configured()) throw new T212Error('No Trading 212 API key is set (T212_API_KEY).');
    const summary = await get<Summary>('/api/v0/equity/account/summary');
    const currency = summary.currency ?? 'GBP';
    await sleep(1100);
    const positions = await get<ApiPosition[]>('/api/v0/equity/positions');
    const list = await instrumentList();
    const toDesk = (t: string) => deskTicker(t, list[t]?.[0]);
    await renameTickers(list);

    const known = await knownRefs();
    const instruments = await getInstruments();
    const note = (i: Instrument | undefined, t212: string | undefined) => {
      if (!t212) return;
      const ticker = toDesk(t212);
      instruments[ticker] = {
        t212, ticker, type: list[t212]?.[1] || instruments[ticker]?.type,
        name: i?.name ?? instruments[ticker]?.name ?? ticker,
        currency: i?.currency ?? instruments[ticker]?.currency ?? currency,
        isin: i?.isin ?? instruments[ticker]?.isin ?? null,
      };
    };
    for (const p of positions) note(p.instrument, p.instrument?.ticker);

    const lines: SyncLine[] = [];
    const take = (l: SyncLine | null) => {
      if (l && !known.has(l.extId) && !lines.some((x) => x.extId === l.extId)) lines.push(l);
    };
    await pages<HistoricalOrder>('/api/v0/equity/history/orders?limit=50', (o) => known.has(`t212:fill:${o.fill?.id ?? o.order?.id}`) || !o.fill, (o) => {
      if (o.order?.status && o.order.status !== 'FILLED' && o.order.status !== 'PARTIALLY_FILLED') return;
      note(o.order?.instrument, o.order?.ticker);
      take(orderLine(o, currency, toDesk));
    });
    await sleep(3100);
    await pages<DividendItem>('/api/v0/equity/history/dividends?limit=50', (d) => known.has(`t212:div:${d.reference}`), (d) => {
      note(d.instrument, d.ticker);
      take(dividendLine(d, toDesk));
    });
    await sleep(3100);
    await pages<TransactionItem>('/api/v0/equity/history/transactions?limit=50', (t) => known.has(`t212:tx:${t.reference}`), (t) => take(transactionLine(t)));

    for (const l of lines.sort((a, b) => a.date.localeCompare(b.date)))
      await q(
        `INSERT INTO ledger (id, book, date, account, kind, ticker, qty, price, currency, amount, note, created_by, ext_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'sync: Trading 212',$12)`,
        [crypto.randomUUID(), BOOK, l.date, l.account, l.kind, l.ticker ?? null, l.qty ?? null, l.price ?? null, l.currency ?? null, l.amount, l.note ?? null, l.extId],
      );
    await saveInstruments(instruments);
    const splits = await addMissingSplits(positions.filter((p) => p.instrument?.ticker).map((p) => ({ ticker: toDesk(p.instrument!.ticker!), qty: Number(p.quantity ?? 0) })));

    const cash = summary.cash ? (summary.cash.availableToTrade ?? 0) + (summary.cash.reservedForOrders ?? 0) + (summary.cash.inPies ?? 0) : null;
    const snap: AccountSnapshot = {
      currency,
      totalValue: summary.totalValue ?? null,
      cash,
      invested: summary.investments?.currentValue ?? null,
      positions: positions
        .filter((p) => p.instrument?.ticker)
        .map((p) => ({
          ticker: toDesk(p.instrument!.ticker!),
          t212: p.instrument!.ticker!,
          name: p.instrument?.name ?? p.instrument!.ticker!,
          qty: Number(p.quantity ?? 0),
          price: p.currentPrice ?? null,
          currency: p.instrument?.currency ?? currency,
          value: p.walletImpact?.currentValue ?? null,
          cost: p.walletImpact?.totalCost ?? null,
        })),
      syncedAt: at,
    };
    await cacheSet(SNAPSHOT_KEY, snap);
    await q(`DELETE FROM cache WHERE key LIKE $1`, [`book:${BOOK}:dash:%`]).catch(() => {});
    const state: SyncState = { lastAt: at, lastOk: at, error: null, added: lines.length + splits };
    await setSyncState(state);
    return state;
  } catch (e) {
    const state: SyncState = { ...prev, lastAt: at, error: (e as Error).message };
    await setSyncState(state).catch(() => {});
    return state;
  }
}

/**
 * Moves the record to a company's current symbol once Trading 212's list shows it has changed
 * (lines synced before we knew used the old code: OAC rather than HIMS).
 */
async function renameTickers(list: Record<string, [string, string]>) {
  const instruments = await getInstruments();
  const notes = (await q<{ value: Record<string, unknown> }>('SELECT value FROM settings WHERE key = $1', ['book:notes']))[0]?.value ?? null;
  let changed = false;
  for (const [old, info] of Object.entries(instruments)) {
    const now = deskTicker(info.t212, list[info.t212]?.[0]);
    if (now === old) continue;
    await q(`UPDATE ledger SET ticker = $1 WHERE book = $2 AND ticker = $3`, [now, BOOK, old]);
    instruments[now] = { ...info, ticker: now };
    delete instruments[old];
    if (notes && notes[old] && !notes[now]) {
      notes[now] = notes[old];
      delete notes[old];
    }
    changed = true;
  }
  if (!changed) return;
  await saveInstruments(instruments);
  if (notes) await q(`UPDATE settings SET value = $1 WHERE key = 'book:notes'`, [JSON.stringify(notes)]);
}

/**
 * Stock splits. Trading 212's history doesn't list them, so a holding bought before a split
 * (NVIDIA's ten-for-one in June 2024, say) shows too few shares. Where the record's share count
 * disagrees with Trading 212's, look up the company's splits and add any after its first trade.
 * Returns how many were added.
 */
export async function addMissingSplits(positions: { ticker: string; qty: number }[]): Promise<number> {
  const rows = await q<{ ticker: string; date: string | Date; kind: string; qty: number | null; ext_id: string | null }>(
    `SELECT ticker, date, kind, qty, ext_id FROM ledger WHERE book = $1 AND deleted_at IS NULL AND ticker IS NOT NULL AND kind IN ('buy','sell','split') ORDER BY date`,
    [BOOK],
  );
  const iso = (d: string | Date) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);
  const byTicker = new Map<string, typeof rows>();
  for (const r of rows) byTicker.set(r.ticker, [...(byTicker.get(r.ticker) ?? []), r]);
  const want = new Map(positions.map((p) => [p.ticker, p.qty]));
  let added = 0;
  for (const [ticker, list] of byTicker) {
    const qtyNow = list.reduce((acc, r) => {
      if (r.kind === 'split') return acc;
      const later = list.filter((x) => x.kind === 'split' && iso(x.date) > iso(r.date)).reduce((f, x) => f * Number(x.qty ?? 1), 1);
      return acc + (r.kind === 'sell' ? -1 : 1) * Number(r.qty ?? 0) * later;
    }, 0);
    if (Math.abs(qtyNow - (want.get(ticker) ?? 0)) < 1e-6 || ticker.includes('-')) continue;
    const first = iso(list[0].date);
    const quote = await getQuote(ticker).catch(() => null);
    for (const sp of quote?.splits ?? []) {
      const ext = `t212:split:${ticker}:${sp.date}`;
      if (sp.date <= first || list.some((x) => x.ext_id === ext)) continue;
      await q(
        `INSERT INTO ledger (id, book, date, account, kind, ticker, qty, price, currency, amount, note, created_by, ext_id)
         VALUES ($1,$2,$3,$4,'split',$5,$6,NULL,NULL,0,$7,'sync: stock splits',$8)`,
        [crypto.randomUUID(), BOOK, sp.date, ACCOUNT, ticker, sp.ratio, `${sp.ratio >= 1 ? `${sp.ratio}-for-1` : `1-for-${Math.round(1 / sp.ratio)}`} split (from Yahoo Finance; Trading 212's history doesn't list splits)`, ext],
      );
      added++;
    }
  }
  return added;
}

/** Syncs when the last good sync is older than `maxAgeMs`. Doesn't wait: the page shows what it has. */
export async function syncIfStale(maxAgeMs = 60 * 60_000): Promise<void> {
  if (!t212Configured()) return;
  const s = await getSyncState();
  const last = Date.parse(s.lastAt ?? '') || 0;
  if (Date.now() - last > maxAgeMs) void syncT212().catch(() => {});
}
