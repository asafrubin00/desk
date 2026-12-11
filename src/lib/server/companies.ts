import 'server-only';

// Companies: everything we own, have owned, assessed, or are watching - in one list.

import { listAssessments } from './assessments';
import { audit, cacheGet, cachePrefetch, cacheSet, q } from './db';
import { lookupTicker, submissions } from './sec';
import { bookDashboard, holdingMeta, listEntries } from './books';
import { fundamentals } from './universe';
import { themesOf } from '../themes';
import { SIGNALS } from '../company-signals';
import { getAnalysts, getSeries, historyFrom, type AnalystView } from './market';
import { closeOn } from '../calc/book';
import type { User } from './session';
import { canonTicker, COUNTRY_INFO, countryOf } from '../ticker';
import { tvQuote } from './tradingview';
import { globalData, globalDataMany } from './global-data';

export interface Tag {
  kind: 'held' | 'assessed' | 'watch' | 'added';
  label: string;
  href?: string;
}

export interface CompanyRow {
  ticker: string;
  name: string;
  tags: Tag[];
  price: number | null;
  dayPct: number | null;
  monthPct: number | null;
  yearLowHigh: [number, number] | null;
  analyst: AnalystView | null;
  upside: number | null;
  earnings: { date: string; confirmed: boolean } | null;
  earningsOverride: string | null;
  note: string;
  watchlists: string[];
  priceError: string | null;
  currency: string; // currency of `price`
  removable: boolean; // never held, so it can be removed from the list
  fund: boolean; // ETF or fund
  sector: string | null;
  industry: string | null;
  country: string | null;
  marketCap: number | null;
  pe: number | null; // price ÷ last financial year's actual EPS
  fwdPe: number | null; // price ÷ next financial year's consensus EPS
  themes: string[];
  signals: string[];
  /** Extra columns for watchlists (TradingView, SEC for US head offices). Null when not on a watchlist. */
  more: RowMore | null;
}

export interface RowMore {
  ytdPct: number | null;
  yearPct: number | null;
  week52: [number, number] | null;
  employees: number | null;
  revenueUsd: number | null;
  revenueGrowthTtm: number | null;
  revenueGrowthNext: number | null;
  eps: number | null;
  epsCurrency: string | null;
  grossMargin: number | null;
  netMargin: number | null;
  roe: number | null;
  debtToEquity: number | null;
  dividendYield: number | null;
  beta: number | null;
  analystCount: number | null;
  hq: string | null;
}

export { SIGNALS } from '../company-signals';

export interface Watchlist {
  id: string;
  name: string;
  /** Short name for links: /w/<slug>. */
  slug: string;
  tickers: string[];
  /** This list's own tags, in order, with a colour slot (1–8). */
  tagDefs: { name: string; color: number }[];
  /** Ticker → tag names. */
  tags: Record<string, string[]>;
}

const today = () => new Date().toISOString().slice(0, 10);
const shift = (iso: string, d: number) => {
  const x = new Date(`${iso}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
};

export async function listWatchlists(): Promise<Watchlist[]> {
  const [rows, slugs, defs, items] = await Promise.all([
    q<{ id: string; name: string; tickers: string[] }>(`SELECT id, name, tickers FROM watchlists ORDER BY created_at`),
    q<{ slug: string; watchlist_id: string }>(`SELECT slug, watchlist_id FROM watchlist_slugs ORDER BY created_at DESC`).catch(() => []),
    q<{ watchlist_id: string; name: string; color: number }>(`SELECT watchlist_id, name, color FROM watchlist_tags ORDER BY position, name`).catch(() => []),
    q<{ watchlist_id: string; ticker: string; name: string }>(`SELECT watchlist_id, ticker, name FROM watchlist_item_tags`).catch(() => []),
  ]);
  const out: Watchlist[] = [];
  for (const r of rows) {
    // The newest short name for the list; lists from before short links get one now.
    const slug = slugs.find((x) => x.watchlist_id === r.id)?.slug ?? (await ensureSlug(r.id, r.name));
    const tagDefs = defs.filter((d) => d.watchlist_id === r.id).map((d) => ({ name: d.name, color: d.color }));
    const tags: Record<string, string[]> = {};
    for (const it of items) if (it.watchlist_id === r.id && tagDefs.some((d) => d.name === it.name)) (tags[it.ticker] ??= []).push(it.name);
    out.push({ ...r, slug, tickers: Array.isArray(r.tickers) ? r.tickers : JSON.parse(r.tickers as unknown as string), tagDefs, tags });
  }
  return out;
}

/** Create a tag on a list (no-op if it exists), set a company's tags, rename or delete a tag. */
export async function addWatchlistTag(id: string, name: string, color: number, user: User): Promise<void> {
  const pos = (await q<{ n: number }>(`SELECT COALESCE(MAX(position), 0) + 1 AS n FROM watchlist_tags WHERE watchlist_id = $1`, [id]))[0]?.n ?? 1;
  await q(`INSERT INTO watchlist_tags (watchlist_id, name, color, position, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (watchlist_id, name) DO NOTHING`, [id, name, color, pos, user.email]);
}
export async function setItemTags(id: string, ticker: string, names: string[]): Promise<void> {
  await q(`DELETE FROM watchlist_item_tags WHERE watchlist_id = $1 AND ticker = $2`, [id, ticker]);
  for (const n of [...new Set(names)]) await q(`INSERT INTO watchlist_item_tags (watchlist_id, ticker, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [id, ticker, n]);
}
export async function renameWatchlistTag(id: string, from: string, to: string): Promise<void> {
  if (from === to) return;
  if ((await q(`SELECT 1 FROM watchlist_tags WHERE watchlist_id = $1 AND name = $2`, [id, to])).length) {
    // Merging into an existing tag.
    await q(`INSERT INTO watchlist_item_tags (watchlist_id, ticker, name) SELECT watchlist_id, ticker, $3 FROM watchlist_item_tags WHERE watchlist_id = $1 AND name = $2 ON CONFLICT DO NOTHING`, [id, from, to]);
    await deleteWatchlistTag(id, from);
    return;
  }
  await q(`UPDATE watchlist_tags SET name = $3 WHERE watchlist_id = $1 AND name = $2`, [id, from, to]);
  await q(`UPDATE watchlist_item_tags SET name = $3 WHERE watchlist_id = $1 AND name = $2`, [id, from, to]);
}
export async function recolorWatchlistTag(id: string, name: string, color: number): Promise<void> {
  await q(`UPDATE watchlist_tags SET color = $3 WHERE watchlist_id = $1 AND name = $2`, [id, name, color]);
}
export async function deleteWatchlistTag(id: string, name: string): Promise<void> {
  await q(`DELETE FROM watchlist_item_tags WHERE watchlist_id = $1 AND name = $2`, [id, name]);
  await q(`DELETE FROM watchlist_tags WHERE watchlist_id = $1 AND name = $2`, [id, name]);
}

/** "AI ideas (mine)" -> "ai-ideas-mine". */
export const slugOf = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'list';

/** Gives a list a short name for links, keeping old ones so earlier links still work. */
async function ensureSlug(id: string, name: string): Promise<string> {
  const base = slugOf(name);
  for (let n = 1; n < 50; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const [taken] = await q<{ watchlist_id: string }>(`SELECT watchlist_id FROM watchlist_slugs WHERE slug = $1`, [slug]);
    if (taken?.watchlist_id === id) {
      await q(`UPDATE watchlist_slugs SET created_at = now() WHERE slug = $1`, [slug]);
      return slug;
    }
    if (!taken) {
      await q(`INSERT INTO watchlist_slugs (slug, watchlist_id) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING`, [slug, id]);
      return slug;
    }
  }
  return id;
}

/** The watchlist a short link points to, if any. */
export async function watchlistBySlug(slug: string): Promise<string | null> {
  const [hit] = await q<{ watchlist_id: string }>(`SELECT watchlist_id FROM watchlist_slugs WHERE slug = $1`, [slug.toLowerCase()]);
  if (hit && (await q(`SELECT id FROM watchlists WHERE id = $1`, [hit.watchlist_id])).length) return hit.watchlist_id;
  return null;
}

export async function companyTable(): Promise<{ rows: CompanyRow[]; watchlists: Watchlist[] }> {
  await tidyTickers();
  const [added, assessments, watchlists, bookEntries, aliasRows, hiddenRows] = await Promise.all([
    q<{ ticker: string; name: string; note: string; earnings_override: string | Date | null }>(`SELECT ticker, name, note, earnings_override FROM companies`),
    listAssessments(),
    listWatchlists(),
    listEntries(),
    q<{ alias: string; ticker: string }>(`SELECT alias, ticker FROM company_aliases`),
    q<{ ticker: string }>(`SELECT ticker FROM company_hidden`),
  ]);
  // Different spellings and merged duplicates become one row.
  const aliases = new Map(aliasRows.map((a) => [a.alias, a.ticker]));
  const resolve = (t: string) => aliases.get(canonTicker(t)) ?? canonTicker(t);
  const hidden = new Set(hiddenRows.map((h) => h.ticker));
  const map = new Map<string, { name: string; tags: Tag[]; note: string; override: string | null; yahoo?: string; nasdaq?: 'stocks' | 'etf' | null; reports: boolean; manual: boolean; currency?: string }>();
  const touch = (raw: string, name: string, extra: Partial<{ yahoo: string; nasdaq: 'stocks' | 'etf' | null; reports: boolean; currency: string }> = {}) => {
    const t = resolve(raw);
    let r = map.get(t);
    if (!r) map.set(t, (r = { name, tags: [], note: '', override: null, reports: true, manual: false, ...extra }));
    return r;
  };
  const heldNow = new Set<string>();
  {
    const qty = new Map<string, number>();
    for (const e of bookEntries) if (e.ticker && (e.kind === 'buy' || e.kind === 'sell')) qty.set(e.ticker, (qty.get(e.ticker) ?? 0) + (e.kind === 'buy' ? 1 : -1) * (e.qty ?? 0));
    for (const [t, n] of qty) if (n > 1e-9) heldNow.add(t);
  }
  const everHeld = [...new Set(bookEntries.filter((e) => e.ticker && e.kind === 'buy').map((e) => e.ticker!))];
  const meta = await holdingMeta(everHeld);
  for (const t of everHeld) {
    const h = meta[t];
    const r = touch(t, h.name, { yahoo: h.yahoo, nasdaq: h.nasdaq ?? null, reports: h.reports });
    r.tags.push({ kind: 'held', label: heldNow.has(t) ? `Held · ${h.bucket === 'core' ? 'Core' : 'Opportunistic'}` : 'Sold', href: '/portfolio#holdings' });
  }
  for (const a of assessments) {
    const decision = a.last_decision ?? a.choice;
    touch(a.ticker, a.company).tags.push({ kind: 'assessed', label: decision ? `Assessed · ${decision[0].toUpperCase()}${decision.slice(1)}` : 'Assessment in progress', href: `/a/${a.id}` });
  }
  for (const c of added) {
    const r = touch(c.ticker, c.name);
    r.note = c.note;
    r.override = c.earnings_override ? new Date(c.earnings_override as string).toISOString().slice(0, 10) : null;
    if (!r.tags.length) {
      r.manual = true;
      r.tags.push({ kind: 'added', label: 'Manual' });
    }
  }
  for (const w of watchlists) {
    w.tickers = [...new Set(w.tickers.map(resolve))];
    for (const t of w.tickers) touch(t, t).tags.push({ kind: 'watch', label: w.name });
  }
  // Removed rows stay out unless we hold them.
  for (const t of hidden) if (map.has(t) && !map.get(t)!.tags.some((x) => x.kind === 'held')) map.delete(t);

  const tickers = [...map.keys()];
  const from = historyFrom();
  // Everything saved for these companies in one go, rather than one database read each.
  await cachePrefetch([
    'nasdaq:screener:v1',
    'fx:v1:ZAR',
    ...tickers.flatMap((t) => [`mkt:v2:${t}:${from}`, `analyst:v1:${t}`, `nasdaq:pe:v1:${t}`, `nasdaq:summary:v2:${t}`, `tvf:v2:${t}`, `hq:v1:${t}`]),
  ]);
  const isFund = (t: string) => map.get(t)!.nasdaq === 'etf' || map.get(t)!.reports === false;
  const [series, analysts, funda, book] = await Promise.all([
    Promise.all(tickers.map((t) => getSeries({ ticker: t, yahoo: map.get(t)!.yahoo, nasdaq: map.get(t)!.nasdaq === undefined ? 'stocks' : map.get(t)!.nasdaq }, from))),
    getAnalysts(tickers.filter((t) => map.get(t)!.reports)),
    fundamentals(tickers.map((t) => ({ ticker: t, fund: isFund(t) }))).catch(() => ({}) as Awaited<ReturnType<typeof fundamentals>>),
    bookDashboard().catch(() => null),
  ]);
  const bookAlerts = new Map((book?.holdings ?? []).map((h) => [h.ticker, h.alerts.map((a) => a.kind)]));
  // Gaps our US sources leave (any non-US listing, mostly) are filled from TradingView.
  // Watchlisted companies also get the extra columns, and anything still showing its ticker as a name gets one.
  const onList = new Set(watchlists.flatMap((w) => w.tickers));
  const gaps = tickers.filter((t) => onList.has(t) || map.get(t)!.name === t || (!isFund(t) && (!analysts[t]?.consensus || !funda[t]?.sector || !funda[t]?.marketCap)));
  const [glob, hqs] = await Promise.all([
    globalDataMany(gaps).catch(() => ({}) as Record<string, null>),
    Promise.all([...onList].map(async (t) => [t, await headOffice(t)] as const)).then((x) => new Map(x)),
  ]);
  const rows: CompanyRow[] = tickers.map((t, i) => {
    const m = map.get(t)!;
    const s = series[i];
    // Johannesburg prices come in cents from every source (CNBC and Yahoo); show rand.
    const zar = /-ZA$/.test(t) && s.source !== 'TradingView'; // TradingView prices are already in rand
    const k = zar ? 0.01 : 1;
    const price = s.last !== null ? s.last * k : null;
    const monthAgo = closeOn(s, shift(today(), -30));
    const yr = s.points.filter((p) => p.date >= shift(today(), -365)).map((p) => p.close * k);
    const g = (glob as Record<string, Awaited<ReturnType<typeof globalData>>>)[t] ?? null;
    const n = analysts[t] ?? null;
    const a: AnalystView | null =
      n?.consensus || n?.target || !g?.analyst
        ? n && !n.earningsDate && g?.nextEarnings ? { ...n, earningsDate: g.nextEarnings } : n
        : {
            ticker: t, earningsDate: n?.earningsDate ?? g.nextEarnings, earningsConfirmed: n?.earningsConfirmed ?? false, earningsTime: n?.earningsTime ?? null,
            consensus: g.analyst.consensus, buy: g.analyst.buy, hold: g.analyst.hold, sell: g.analyst.sell,
            target: g.analyst.target, targetLow: g.analyst.targetLow, targetHigh: g.analyst.targetHigh,
            fetchedAt: new Date().toISOString(), source: 'TradingView', upside: g.analyst.upside,
          };
    const est = a?.earningsDate && a.earningsDate >= today() ? { date: a.earningsDate, confirmed: a.earningsConfirmed } : null;
    return {
      ticker: t,
      name: m.name === t && g?.name ? g.name : m.name,
      tags: m.tags,
      price,
      dayPct: s.last && s.prevClose ? s.last / s.prevClose - 1 : null,
      monthPct: price && monthAgo ? price / (monthAgo * k) - 1 : null,
      yearLowHigh: yr.length >= 20 ? [Math.min(...yr), Math.max(...yr)] : null,
      analyst: a && (a.consensus || a.target) ? a : null,
      upside: a?.upside ?? (a?.target && price && !countryOf(t) ? a.target / price - 1 : null),
      earnings: m.override && m.override >= today() ? { date: m.override, confirmed: true } : est,
      earningsOverride: m.override,
      note: m.note,
      watchlists: watchlists.filter((w) => w.tickers.includes(t)).map((w) => w.id),
      priceError: s.error ?? null,
      // London prices are in pence on some feeds, so they keep no currency label.
      currency: m.currency ?? (/-ZA$/.test(t) ? 'ZAR' : countryOf(t) && countryOf(t) !== 'GB' && !t.includes('.') ? COUNTRY_INFO[countryOf(t)!]?.[1] ?? 'local' : (/\.[A-Z]{1,3}$/.test(t) && !t.startsWith('BRK.')) || /-[A-Z]{2}$/.test(t) ? 'local' : 'USD'),
      removable: !m.tags.some((x) => x.kind === 'held'),
      fund: isFund(t),
      sector: funda[t]?.sector ?? g?.sector ?? (isFund(t) ? 'Fund' : null),
      industry: funda[t]?.industry ?? g?.industry ?? null,
      country: funda[t]?.country ?? (countryOf(t) ? COUNTRY_INFO[countryOf(t)!]?.[0] ?? null : null),
      marketCap: funda[t]?.marketCap ?? g?.marketCapUsd ?? null,
      pe: funda[t]?.pe ?? (g?.peTtm && g.peTtm >= 1 && g.peTtm < 500 ? g.peTtm : null),
      fwdPe: funda[t]?.fwdPe ?? null,
      themes: themesOf(t),
      signals: [],
      more: onList.has(t)
        ? {
            ytdPct: g?.ytdPct ?? null,
            yearPct: g?.yearPct ?? null,
            week52: g?.week52 ?? null,
            employees: g?.employees ?? null,
            revenueUsd: g?.revenueUsd ?? null,
            revenueGrowthTtm: g?.revenueGrowthTtm ?? null,
            revenueGrowthNext: g?.revenueGrowthNext ?? null,
            eps: g?.epsTtm ?? null,
            epsCurrency: g?.epsCurrency ?? null,
            grossMargin: g?.grossMargin ?? null,
            netMargin: g?.netMargin ?? null,
            roe: g?.roe ?? null,
            debtToEquity: g?.debtToEquity ?? null,
            dividendYield: g?.dividendYieldPct !== null && g?.dividendYieldPct !== undefined ? g.dividendYieldPct / 100 : null,
            beta: g?.beta ?? null,
            analystCount: g?.analyst?.total ?? null,
            hq: hqs.get(t) ?? (g?.country ?? null),
          }
        : null,
    };
  });
  const in14 = shift(today(), 14);
  for (const r of rows) {
    const al = bookAlerts.get(r.ticker) ?? [];
    if (al.includes('drop')) r.signals.push(SIGNALS.belowCost);
    if (al.includes('trim')) r.signals.push(SIGNALS.trim);
    if (r.earnings && r.earnings.date <= in14) r.signals.push(SIGNALS.results);
    if (r.price !== null && r.yearLowHigh && r.yearLowHigh[1] > r.yearLowHigh[0] * 1.02) {
      const [lo, hi] = r.yearLowHigh;
      if (r.price <= lo * 1.05) r.signals.push(SIGNALS.nearLow);
      if (r.price >= hi * 0.97) r.signals.push(SIGNALS.nearHigh);
    }
    if (r.upside !== null && r.upside >= 0.2) r.signals.push(SIGNALS.upside);
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return { rows, watchlists };
}

/** Head office for US-listed companies from their SEC filing ("Austin, TX"); null otherwise. Cached for a month. */
async function headOffice(t: string): Promise<string | null> {
  if (countryOf(t) || t.includes('-')) return null;
  const key = `hq:v1:${t}`;
  const hit = await cacheGet<string | null>(key, 30 * 86_400_000).catch(() => null);
  if (hit?.fresh) return hit.value;
  try {
    const m = await lookupTicker(t);
    if (!m) return hit?.value ?? null;
    const a = (await submissions(m.cik)).addresses?.business;
    const v = a?.city ? `${titleCase(a.city)}, ${a.stateOrCountry && /^[A-Z]{2}$/.test(a.stateOrCountry) ? a.stateOrCountry : (a.stateOrCountryDescription ?? '')}`.replace(/, $/, '') : null;
    await cacheSet(key, v).catch(() => {});
    return v;
  } catch {
    return hit?.value ?? null;
  }
}
const titleCase = (x: string) => x.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

/** Looks the ticker up so we only add real ones, and gets its name. */
export async function addCompany(ticker: string, user: User, knownName?: string): Promise<{ name: string }> {
  const raw = canonTicker(ticker);
  const t = (await q<{ ticker: string }>(`SELECT ticker FROM company_aliases WHERE alias = $1`, [raw]))[0]?.ticker ?? raw;
  await q(`DELETE FROM company_hidden WHERE ticker = $1`, [t]);
  const s = await getSeries({ ticker: t, nasdaq: 'stocks' }, historyFrom());
  if (!s.last) {
    const etf = await getSeries({ ticker: t, nasdaq: 'etf' }, historyFrom());
    if (!etf.last) throw new Error(`No price found for “${t}”. Try searching by company name instead.`);
  }
  const name = knownName?.trim() || (await lookupName(t)) || t;
  await q(`INSERT INTO companies (ticker, name, added_by) VALUES ($1, $2, $3) ON CONFLICT (ticker) DO NOTHING`, [t, name, user.email]);
  await audit(user.email, 'company.add', null, { ticker: t });
  return { name };
}

async function lookupName(t: string): Promise<string | null> {
  if (/-[A-Z]{2}$/.test(t)) {
    const tv = await tvQuote(t).catch(() => null);
    if (tv?.name) return tv.name;
  }
  try {
    const r = await fetch(`https://api.nasdaq.com/api/quote/${encodeURIComponent(t)}/info?assetclass=stocks`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) Chrome/124', Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
      signal: AbortSignal.timeout(8000),
    });
    const n: string | undefined = (await r.json())?.data?.companyName;
    if (n) return n.replace(/ (Common Stock|Class A Common Stock|Ordinary Shares|Inc\. Common Stock|American Depositary Shares.*)$/i, '').trim();
  } catch {}
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?range=1d&interval=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
    const m = (await r.json())?.chart?.result?.[0]?.meta;
    return m?.longName ?? m?.shortName ?? null;
  } catch {
    return null;
  }
}

export async function updateCompany(ticker: string, patch: { note?: string; earningsOverride?: string | null; name?: string }, user: User) {
  const t = canonTicker(ticker);
  await q(`INSERT INTO companies (ticker, name, added_by) VALUES ($1, $1, $2) ON CONFLICT (ticker) DO NOTHING`, [t, user.email]);
  if (patch.note !== undefined) await q(`UPDATE companies SET note = $2 WHERE ticker = $1`, [t, patch.note]);
  if (patch.earningsOverride !== undefined) await q(`UPDATE companies SET earnings_override = $2 WHERE ticker = $1`, [t, patch.earningsOverride]);
  if (patch.name) await q(`UPDATE companies SET name = $2 WHERE ticker = $1`, [t, patch.name]);
  await audit(user.email, 'company.update', null, { ticker: t, ...patch });
}

const heldTickers = async () => new Set((await listEntries()).filter((e) => e.ticker && e.kind === 'buy').map((e) => canonTicker(e.ticker!)));

/** Takes a company off the Companies list: its notes and watchlist places go; an assessment is kept but no longer lists it. */
export async function removeCompany(ticker: string, user: User): Promise<{ ticker: string; name: string | null; note: string; watchlists: string[] }> {
  const t = canonTicker(ticker);
  if ((await heldTickers()).has(t)) throw new Error('It’s in the portfolio’s record, so it stays on the list.');
  // What goes, so the page can offer Undo.
  const [row] = await q<{ name: string; note: string }>(`SELECT name, note FROM companies WHERE ticker = $1`, [t]);
  const lists = (await listWatchlists()).filter((w) => w.tickers.includes(t)).map((w) => w.id);
  await q(`DELETE FROM companies WHERE ticker = $1`, [t]);
  await q(`UPDATE watchlists SET tickers = tickers - $1::text WHERE tickers @> jsonb_build_array($1::text)`, [t]);
  await q(`INSERT INTO company_hidden (ticker, hidden_by) VALUES ($1, $2) ON CONFLICT (ticker) DO NOTHING`, [t, user.email]);
  await audit(user.email, 'company.remove', null, { ticker: t });
  return { ticker: t, name: row?.name ?? null, note: row?.note ?? '', watchlists: lists };
}

/**
 * Folds one row into another: `drop` disappears and its notes, watchlist places and
 * results plan move to `keep`. Spelling twins (RHM.DE and RHM-DE) also move their
 * assessments; a different listing of the same company keeps its own assessment, shown on
 * the kept row. Later searches for `drop` land on `keep`.
 */
export async function mergeCompanies(keepIn: string, dropIn: string, user: User | null) {
  const keep = canonTicker(keepIn);
  const drop = canonTicker(dropIn);
  if (keep === drop) return;
  const held = await heldTickers();
  if (held.has(drop) && !held.has(keep)) throw new Error(`${drop} is in the portfolio, so keep that one and merge the other into it.`);
  const [k] = await q<{ note: string; earnings_override: string | Date | null }>(`SELECT note, earnings_override FROM companies WHERE ticker = $1`, [keep]);
  const [d] = await q<{ name: string; note: string; earnings_override: string | Date | null; added_by: string }>(`SELECT name, note, earnings_override, added_by FROM companies WHERE ticker = $1`, [drop]);
  if (d) {
    if (k) {
      const note = [k.note, d.note].filter((x) => x?.trim()).filter((x, i, a) => a.indexOf(x) === i).join('\n\n');
      await q(`UPDATE companies SET note = $2, earnings_override = COALESCE(earnings_override, $3) WHERE ticker = $1`, [keep, note, d.earnings_override]);
    } else {
      await q(`INSERT INTO companies (ticker, name, note, earnings_override, added_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (ticker) DO NOTHING`, [keep, d.name, d.note, d.earnings_override, d.added_by]);
    }
    await q(`DELETE FROM companies WHERE ticker = $1`, [drop]);
  }
  for (const w of await listWatchlists()) {
    if (!w.tickers.some((t) => canonTicker(t) === drop)) continue;
    const next = [...new Set(w.tickers.map((t) => (canonTicker(t) === drop ? keep : t)))];
    await q(`UPDATE watchlists SET tickers = $2 WHERE id = $1`, [w.id, JSON.stringify(next)]);
  }
  const twins = drop.replace(/[.-]/g, '') === keep.replace(/[.-]/g, '');
  if (twins) {
    for (const a of await q<{ id: string; ticker: string }>(`SELECT id, ticker FROM assessments`)) if (canonTicker(a.ticker) === drop) await q(`UPDATE assessments SET ticker = $2 WHERE id = $1`, [a.id, keep]);
  }
  const [hasPlan] = await q<{ ticker: string }>(`SELECT ticker FROM plans WHERE ticker = $1`, [keep]);
  if (hasPlan) await q(`DELETE FROM plans WHERE ticker = $1`, [drop]);
  else await q(`UPDATE plans SET ticker = $2 WHERE ticker = $1`, [drop, keep]);
  await q(`DELETE FROM company_hidden WHERE ticker = $1`, [keep]);
  await q(`INSERT INTO company_aliases (alias, ticker, merged_by) VALUES ($1, $2, $3) ON CONFLICT (alias) DO UPDATE SET ticker = EXCLUDED.ticker`, [drop, keep, user?.email ?? 'system']);
  await q(`UPDATE company_aliases SET ticker = $2 WHERE ticker = $1`, [drop, keep]);
  await audit(user?.email ?? 'system', 'company.merge', null, { keep, drop });
}

/** Once: stored tickers written the old way (RHM.DE) are rewritten the Desk's way (RHM-DE), merging any twins. */
let tidied = false;
async function tidyTickers() {
  if (tidied) return;
  tidied = true;
  const done = await q<{ key: string }>(`SELECT key FROM settings WHERE key = 'migr:canon-ticker:v1'`).catch(() => [{ key: 'x' }]);
  if (done.length) return;
  const seen = new Set<string>();
  const companies = await q<{ ticker: string }>(`SELECT ticker FROM companies`);
  for (const c of companies) {
    const t = canonTicker(c.ticker);
    if (t === c.ticker) continue;
    if (companies.some((x) => x.ticker === t) || seen.has(t)) {
      // A twin already exists: keep its row, adding this one's note and results date.
      const [d] = await q<{ note: string; earnings_override: string | Date | null }>(`SELECT note, earnings_override FROM companies WHERE ticker = $1`, [c.ticker]);
      if (d?.note?.trim()) await q(`UPDATE companies SET note = CASE WHEN note = '' THEN $2 ELSE note || E'\n\n' || $2 END WHERE ticker = $1`, [t, d.note]);
      if (d?.earnings_override) await q(`UPDATE companies SET earnings_override = COALESCE(earnings_override, $2) WHERE ticker = $1`, [t, d.earnings_override]);
      await q(`DELETE FROM companies WHERE ticker = $1`, [c.ticker]);
    } else await q(`UPDATE companies SET ticker = $2 WHERE ticker = $1`, [c.ticker, t]);
    seen.add(t);
  }
  for (const a of await q<{ id: string; ticker: string }>(`SELECT id, ticker FROM assessments`)) if (canonTicker(a.ticker) !== a.ticker) await q(`UPDATE assessments SET ticker = $2 WHERE id = $1`, [a.id, canonTicker(a.ticker)]);
  for (const w of await listWatchlists()) {
    const next = [...new Set(w.tickers.map(canonTicker))];
    if (JSON.stringify(next) !== JSON.stringify(w.tickers)) await q(`UPDATE watchlists SET tickers = $2 WHERE id = $1`, [w.id, JSON.stringify(next)]);
  }
  for (const p of await q<{ ticker: string }>(`SELECT ticker FROM plans`)) if (canonTicker(p.ticker) !== p.ticker) await q(`UPDATE plans SET ticker = $2 WHERE ticker = $1`, [p.ticker, canonTicker(p.ticker)]).catch(() => {});
  await q(`INSERT INTO settings (key, value, updated_by) VALUES ('migr:canon-ticker:v1', 'true', 'system') ON CONFLICT (key) DO NOTHING`);
}

export async function createWatchlist(name: string, user: User): Promise<string> {
  const id = crypto.randomUUID();
  await q(`INSERT INTO watchlists (id, name, tickers, created_by) VALUES ($1, $2, '[]', $3)`, [id, name, user.email]);
  await ensureSlug(id, name);
  return id;
}

export async function setWatchlist(id: string, patch: { name?: string; tickers?: string[] }) {
  if (patch.name) {
    await q(`UPDATE watchlists SET name = $2 WHERE id = $1`, [id, patch.name]);
    await ensureSlug(id, patch.name);
  }
  if (patch.tickers) await q(`UPDATE watchlists SET tickers = $2 WHERE id = $1`, [id, JSON.stringify([...new Set(patch.tickers.map(canonTicker))])]);
}

/** Adds or removes one company without touching the rest of the list (safe if two people edit at once). */
export async function setWatchlistMember(id: string, ticker: string, on: boolean, user: User): Promise<boolean> {
  const t = canonTicker(ticker);
  const rows = on
    ? await q<{ id: string }>(`UPDATE watchlists SET tickers = tickers || jsonb_build_array($2::text) WHERE id = $1 AND NOT tickers @> jsonb_build_array($2::text) RETURNING id`, [id, t])
    : await q<{ id: string }>(`UPDATE watchlists SET tickers = tickers - $2::text WHERE id = $1 AND tickers @> jsonb_build_array($2::text) RETURNING id`, [id, t]);
  if (rows.length) await audit(user.email, on ? 'watchlist.add' : 'watchlist.remove', null, { id, ticker: t });
  return rows.length > 0;
}

export async function deleteWatchlist(id: string) {
  await q(`DELETE FROM watchlists WHERE id = $1`, [id]);
}
