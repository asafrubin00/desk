// Export and import of watchlists as plain text, so a list (or a few companies from it) can be
// copied from one Desk to another by clipboard or file. Nothing is sent anywhere: the person
// copies what they chose and pastes it in on the other side.
//
// The text is JSON in the shape below. Import also takes a bare list of tickers ("MSFT, AAPL"
// or one per line), so a list from anywhere else can be pasted in too.

import { canonTicker } from './ticker';

export const TRANSFER_FORMAT = 'desk-watchlist';
export const TRANSFER_VERSION = 1;
export const MAX_ITEMS = 300;

export interface TransferItem {
  ticker: string;
  name?: string;
  note?: string;
  tags?: string[];
}

export interface TransferFile {
  format: typeof TRANSFER_FORMAT;
  version: number;
  name: string;
  exportedAt: string;
  tagDefs: { name: string; color: number }[];
  items: TransferItem[];
}

export interface ExportSource {
  name: string;
  tickers: string[];
  tagDefs: { name: string; color: number }[];
  tags: Record<string, string[]>;
  /** Ticker → company name and note, where known. */
  companies: Map<string, { name: string; note: string }>;
}

/** Builds the export for the chosen tickers (all of the list when none are given), in list order. */
export function buildExport(src: ExportSource, opts: { tickers?: string[]; notes?: boolean; tags?: boolean } = {}): TransferFile {
  const want = opts.tickers?.length ? new Set(opts.tickers.map(canonTicker)) : null;
  const picked = src.tickers.filter((t) => !want || want.has(canonTicker(t)));
  const items: TransferItem[] = picked.map((t) => {
    const c = src.companies.get(t);
    const it: TransferItem = { ticker: t };
    if (c?.name && c.name !== t) it.name = c.name;
    if (opts.notes !== false && c?.note?.trim()) it.note = c.note.trim();
    const tags = src.tags[t];
    if (opts.tags !== false && tags?.length) it.tags = [...tags];
    return it;
  });
  const used = new Set(items.flatMap((i) => i.tags ?? []));
  return {
    format: TRANSFER_FORMAT,
    version: TRANSFER_VERSION,
    name: src.name,
    exportedAt: new Date().toISOString(),
    tagDefs: opts.tags === false ? [] : src.tagDefs.filter((d) => used.has(d.name)),
    items,
  };
}

/** A narrower copy of an export: only some companies, and with or without notes and tags. */
export function narrowExport(file: TransferFile, opts: { tickers?: string[]; notes?: boolean; tags?: boolean }): TransferFile {
  const want = opts.tickers ? new Set(opts.tickers) : null;
  const items = file.items
    .filter((i) => !want || want.has(i.ticker))
    .map((i) => {
      const it: TransferItem = { ticker: i.ticker };
      if (i.name) it.name = i.name;
      if (opts.notes !== false && i.note) it.note = i.note;
      if (opts.tags !== false && i.tags?.length) it.tags = i.tags;
      return it;
    });
  const used = new Set(items.flatMap((i) => i.tags ?? []));
  return { ...file, tagDefs: file.tagDefs.filter((d) => used.has(d.name)), items };
}

export type Parsed = { ok: true; name: string | null; tagDefs: { name: string; color: number }[]; items: TransferItem[] } | { ok: false; error: string };

const TICKER = /^[A-Z0-9][A-Z0-9.\-/^=]{0,19}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Reads pasted or uploaded text: an export from a Desk, or a plain list of tickers. */
export function parseTransfer(text: string): Parsed {
  const raw = text.trim();
  if (!raw) return { ok: false, error: 'Nothing to import. Paste an exported watchlist or a list of tickers.' };
  if (raw.startsWith('{')) {
    let j: unknown;
    try {
      j = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'That looks like an export but it’s incomplete. Copy it again in full.' };
    }
    const o = j as Partial<TransferFile>;
    if (o.format !== TRANSFER_FORMAT || !Array.isArray(o.items)) return { ok: false, error: 'That isn’t a watchlist export.' };
    if (typeof o.version === 'number' && o.version > TRANSFER_VERSION) return { ok: false, error: 'That export comes from a newer version of the Desk. Update this one first.' };
    const tagDefs = (Array.isArray(o.tagDefs) ? o.tagDefs : [])
      .map((d) => ({ name: str((d as { name?: unknown })?.name, 30), color: Number((d as { color?: unknown })?.color) }))
      .filter((d): d is { name: string; color: number } => !!d.name)
      .map((d) => ({ name: d.name, color: Number.isInteger(d.color) && d.color >= 1 && d.color <= 8 ? d.color : 1 }));
    const seen = new Set<string>();
    const items: TransferItem[] = [];
    for (const x of o.items as unknown[]) {
      const t = str((x as { ticker?: unknown })?.ticker, 20);
      if (!t) continue;
      const ticker = canonTicker(t);
      if (!TICKER.test(ticker) || seen.has(ticker)) continue;
      seen.add(ticker);
      const it: TransferItem = { ticker };
      const name = str((x as { name?: unknown }).name, 120);
      const note = str((x as { note?: unknown }).note, 5000);
      const tags = (x as { tags?: unknown }).tags;
      if (name) it.name = name;
      if (note) it.note = note;
      if (Array.isArray(tags)) {
        const clean = [...new Set(tags.map((g) => str(g, 30)).filter((g): g is string => !!g))].slice(0, 12);
        if (clean.length) it.tags = clean;
      }
      items.push(it);
    }
    if (!items.length) return { ok: false, error: 'That export has no companies in it.' };
    if (items.length > MAX_ITEMS) return { ok: false, error: `That’s ${items.length} companies; a watchlist holds up to ${MAX_ITEMS}.` };
    return { ok: true, name: str(o.name, 60) ?? null, tagDefs, items };
  }
  // A plain list: split on commas, spaces, semicolons and new lines; "$MSFT" is fine too.
  const words = raw.split(/[\s,;]+/).map((w) => w.replace(/^\$/, '')).filter(Boolean);
  const bad = words.filter((w) => !TICKER.test(canonTicker(w)));
  if (bad.length) return { ok: false, error: `These don’t look like tickers: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '…' : ''}` };
  const items = [...new Set(words.map(canonTicker))].map((ticker) => ({ ticker }));
  if (items.length > MAX_ITEMS) return { ok: false, error: `That’s ${items.length} tickers; a watchlist holds up to ${MAX_ITEMS}.` };
  return { ok: true, name: null, tagDefs: [], items };
}

/** Joins two notes: keeps the current one and adds the imported one below, unless it says the same. */
export function mergeNote(current: string, incoming: string): string {
  const a = current.trim();
  const b = incoming.trim();
  if (!b || a === b || a.includes(b)) return current;
  return a ? `${a}\n\n${b}` : b;
}
