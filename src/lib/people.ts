// Shapes and pure helpers for a company's owners, insiders and leadership: shared by the
// server (which fetches them) and the company page (which draws them).

export interface Holder {
  name: string;
  kind: 'institution' | 'insider';
  shares: number;
  /** Share of shares outstanding, 0 to 1. */
  pct: number | null;
  /** Change in shares at the last filing (institutions only). */
  change: number | null;
  date: string | null;
}

export interface InsiderTrade {
  date: string; // YYYY-MM-DD
  name: string;
  relation: string; // Officer, Director, 10% owner
  kind: 'buy' | 'sell' | 'other';
  /** As Nasdaq describes it: "Buy", "Automatic Sell", "Acquisition (Non Open Market)". */
  type: string;
  shares: number;
  price: number | null;
  value: number | null;
  held: number | null;
}

export interface Ownership {
  asOf: string | null;
  sharesOutstanding: number | null;
  institutionsPct: number | null;
  /** Shares held by insiders who filed in the last two years, as a share of the total. */
  insidersPct: number | null;
  institutionCount: number | null;
  activity: { increased: number; decreased: number; opened: number; closed: number } | null;
  top: Holder[];
  trades: InsiderTrade[];
  error: string | null;
}

export interface Leader {
  name: string;
  title: string;
  age: number | null;
  since: string | null;
  /** Shares held, from their latest insider filing, when we can match the name. */
  shares: number | null;
}

export interface Leadership {
  executives: Leader[];
  board: Leader[];
  source: { label: string; url: string } | null;
  note: string | null;
}

const num = (s: string | null | undefined) => {
  if (!s) return null;
  const t = s.replace(/[$,%\s]/g, '');
  const neg = /^\(.*\)$/.test(t);
  const n = Number(t.replace(/[()]/g, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
};
export const usDate = (s: string | null | undefined) => {
  const m = s?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};

export function tradeKind(type: string): InsiderTrade['kind'] {
  if (/^buy$/i.test(type.trim())) return 'buy';
  if (/sell/i.test(type)) return 'sell';
  return 'other';
}

/** Nasdaq's insider transaction rows, as trades. */
export function parseTrades(rows: Record<string, string>[]): InsiderTrade[] {
  const out: InsiderTrade[] = [];
  for (const r of rows) {
    const date = usDate(r.lastDate);
    const shares = num(r.sharesTraded);
    if (!date || !shares) continue;
    const price = num(r.lastPrice);
    out.push({
      date,
      name: titleName(r.insider ?? ''),
      relation: r.relation ?? '',
      kind: tradeKind(r.transactionType ?? ''),
      type: r.transactionType ?? '',
      shares,
      price: price && price > 0 ? price : null,
      value: price && price > 0 ? price * shares : null,
      held: num(r.sharesHeld),
    });
  }
  return out;
}

/** "HUANG JEN HSUN" -> "Jen Hsun Huang" (Nasdaq and SEC list surname first). */
export function titleName(raw: string): string {
  const parts = raw.trim().replace(/\s+/g, ' ').split(' ');
  if (parts.length < 2) return cap(raw);
  const [last, ...rest] = parts;
  return cap([...rest, last].join(' '));
}
const cap = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
    .replace(/\bMc(\p{L})/gu, (_, b) => `Mc${b.toUpperCase()}`)
    .replace(/\b(Ii|Iii|Iv|Jr|Sr)\b\.?/g, (w) => (w.startsWith('J') || w.startsWith('S') ? w : w.toUpperCase()));

/** Latest holding of each insider: the most recent row per person. */
export function latestHoldings(trades: InsiderTrade[]): { name: string; relation: string; held: number; date: string }[] {
  const by = new Map<string, { name: string; relation: string; held: number; date: string }>();
  for (const t of [...trades].sort((a, b) => b.date.localeCompare(a.date))) {
    if (t.held === null || by.has(t.name)) continue;
    by.set(t.name, { name: t.name, relation: t.relation, held: t.held, date: t.date });
  }
  return [...by.values()];
}

/** Monthly insider buying and selling in dollars, oldest first, for the last `months` months. */
export function monthlyTrades(trades: InsiderTrade[], months: number, today = new Date().toISOString().slice(0, 10)): { month: string; bought: number; sold: number; buys: number; sells: number }[] {
  const [y, m] = today.split('-').map(Number);
  const out = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    return { month: d.toISOString().slice(0, 7), bought: 0, sold: 0, buys: 0, sells: 0 };
  });
  const idx = new Map(out.map((o, i) => [o.month, i]));
  for (const t of trades) {
    const i = idx.get(t.date.slice(0, 7));
    if (i === undefined || t.kind === 'other') continue;
    if (t.kind === 'buy') {
      out[i].bought += t.value ?? 0;
      out[i].buys++;
    } else {
      out[i].sold += t.value ?? 0;
      out[i].sells++;
    }
  }
  return out;
}

const tokens = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 1);

/** Whether two spellings of a name are the same person: same surname and first name or initial. */
export function sameName(a: string, b: string): boolean {
  const x = tokens(a);
  const y = tokens(b);
  if (!x.length || !y.length) return false;
  const shared = x.filter((t) => y.includes(t));
  if (shared.length >= 2) return true;
  // "Jensen Huang" vs "Jen Hsun Huang": surname plus a first-name initial.
  return shared.length === 1 && x.at(-1) === y.at(-1) && x[0][0] === y[0][0];
}
