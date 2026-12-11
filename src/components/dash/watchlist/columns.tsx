// Every column a watchlist can show. Each person picks theirs per watchlist (saved on the Desk).

import Link from 'next/link';
import type { ReactNode } from 'react';
import type { CompanyRow } from '@/lib/server/companies';
import { day, Move, Pill, pctS, usd, when } from '../bits';

export interface Column {
  id: string;
  label: string;
  group: 'Basics' | 'Price' | 'Size' | 'Results' | 'Valuation' | 'Analysts' | 'Dates';
  align?: 'right';
  /** Short explanation shown on hover over the header. */
  hint?: string;
  cell: (r: CompanyRow) => ReactNode;
  /** For sorting; null sorts last. */
  sort?: (r: CompanyRow) => number | string | null;
  /** Never hidden. */
  fixed?: boolean;
  /** How the column filters: pick from its values, or a min/max range (entered in `unit`). */
  filter?: { kind: 'values'; get: (r: CompanyRow) => string[] } | { kind: 'range'; get: (r: CompanyRow) => number | null; unit: 'pct' | 'num' | 'bn' };
}

const vals = (f: (r: CompanyRow) => string | null | undefined) => ({ kind: 'values' as const, get: (r: CompanyRow) => { const v = f(r); return v ? [v] : []; } });
const rng = (f: (r: CompanyRow) => number | null | undefined, unit: 'pct' | 'num' | 'bn' = 'num') => ({ kind: 'range' as const, get: (r: CompanyRow) => f(r) ?? null, unit });

const big = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}tn`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(0)}m`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
};
const pc = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? '-' : `${(n * 100).toFixed(d)}%`);
const num = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? '-' : n.toFixed(d));
const price = (r: CompanyRow) => (r.price === null ? '-' : r.currency === 'USD' ? usd(r.price, 2) : `${r.currency === 'local' ? '' : `${r.currency} `}${r.price.toFixed(2)}`);
const dash = <span className="text-muted">-</span>;

function Range52({ r }: { r: CompanyRow }) {
  const lh = r.more?.week52 ?? r.yearLowHigh;
  if (!lh || r.price === null || lh[1] <= lh[0]) return dash;
  const t = Math.max(0, Math.min(1, (r.price - lh[0]) / (lh[1] - lh[0])));
  return (
    <span className="inline-flex items-center gap-1.5" title={`52-week low ${lh[0].toFixed(2)}, high ${lh[1].toFixed(2)}; now ${Math.round(t * 100)}% of the way up`}>
      <span className="relative w-16 h-1 rounded-full bg-rule">
        <span className="absolute top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-ink" style={{ left: `calc(${t * 100}% - 3px)` }} />
      </span>
    </span>
  );
}

export const COLUMNS: Column[] = [
  { id: 'ticker', label: 'Ticker', group: 'Basics', fixed: true, cell: (r) => <span className="font-medium text-ink num">{r.ticker}</span>, sort: (r) => r.ticker },
  {
    id: 'name',
    label: 'Company',
    group: 'Basics',
    fixed: true,
    cell: (r) => (
      <Link href={`/companies/${encodeURIComponent(r.ticker)}`} className="text-ink hover:underline underline-offset-4 truncate block max-w-[28ch]" title={r.name}>
        {r.name}
      </Link>
    ),
    sort: (r) => r.name.toLowerCase(),
  },
  {
    id: 'exposure',
    label: 'Exposure',
    group: 'Basics',
    hint: 'Where it shows up: held in the portfolio, an assessment, or added by hand',
    cell: (r) => (
      <span className="flex flex-nowrap gap-1">
        {r.tags
          .filter((x) => x.kind !== 'watch')
          .map((x, i) =>
            x.href ? (
              <Link key={i} href={x.href}>
                <Pill tone={x.kind === 'held' ? 'accent' : 'plain'}>{x.label}</Pill>
              </Link>
            ) : (
              <Pill key={i}>{x.label}</Pill>
            ),
          )}
      </span>
    ),
  },
  { id: 'sector', label: 'Sector', group: 'Basics', cell: (r) => r.sector ?? dash, sort: (r) => r.sector },
  { id: 'industry', label: 'Industry', group: 'Basics', cell: (r) => r.industry ?? dash, sort: (r) => r.industry },
  { id: 'hq', label: 'Head office', group: 'Basics', hint: 'City for US companies (from SEC filings); country otherwise', cell: (r) => r.more?.hq ?? r.country ?? dash, sort: (r) => r.more?.hq ?? r.country },

  { id: 'price', label: 'Price', group: 'Price', align: 'right', cell: price, sort: (r) => r.price },
  { id: 'day', label: 'Today', group: 'Price', align: 'right', cell: (r) => <Move v={r.dayPct}>{pctS(r.dayPct)}</Move>, sort: (r) => r.dayPct },
  { id: 'month', label: '1 month', group: 'Price', align: 'right', cell: (r) => <Move v={r.monthPct}>{pctS(r.monthPct)}</Move>, sort: (r) => r.monthPct },
  { id: 'ytd', label: 'YTD', group: 'Price', align: 'right', hint: 'Since 1 January', cell: (r) => <Move v={r.more?.ytdPct}>{pctS(r.more?.ytdPct)}</Move>, sort: (r) => r.more?.ytdPct ?? null },
  { id: 'year', label: '1 year', group: 'Price', align: 'right', cell: (r) => <Move v={r.more?.yearPct}>{pctS(r.more?.yearPct)}</Move>, sort: (r) => r.more?.yearPct ?? null },
  { id: 'range52', label: '52-week range', group: 'Price', hint: 'Where the price sits between its lowest and highest of the past year', cell: (r) => <Range52 r={r} />, sort: (r) => {
      const lh = r.more?.week52 ?? r.yearLowHigh;
      return lh && r.price !== null && lh[1] > lh[0] ? (r.price - lh[0]) / (lh[1] - lh[0]) : null;
    } },

  { id: 'mcap', label: 'Market cap', group: 'Size', align: 'right', cell: (r) => big(r.marketCap), sort: (r) => r.marketCap },
  { id: 'employees', label: 'Employees', group: 'Size', align: 'right', cell: (r) => (r.more?.employees ? r.more.employees.toLocaleString('en-US') : dash), sort: (r) => r.more?.employees ?? null },

  { id: 'revenue', label: 'Revenue', group: 'Results', align: 'right', hint: 'Latest full financial year, in US dollars', cell: (r) => big(r.more?.revenueUsd), sort: (r) => r.more?.revenueUsd ?? null },
  { id: 'revGrowth', label: 'Revenue growth', group: 'Results', align: 'right', hint: 'Last 12 months against the 12 before', cell: (r) => <Move v={r.more?.revenueGrowthTtm}>{pctS(r.more?.revenueGrowthTtm, 0)}</Move>, sort: (r) => r.more?.revenueGrowthTtm ?? null },
  { id: 'revNext', label: 'Revenue forecast', group: 'Results', align: 'right', hint: 'Analysts’ expected revenue growth next financial year', cell: (r) => <Move v={r.more?.revenueGrowthNext}>{pctS(r.more?.revenueGrowthNext, 0)}</Move>, sort: (r) => r.more?.revenueGrowthNext ?? null },
  { id: 'eps', label: 'EPS', group: 'Results', align: 'right', hint: 'Earnings per share, last 12 months', cell: (r) => (r.more?.eps === null || r.more?.eps === undefined ? dash : `${r.more.epsCurrency && r.more.epsCurrency !== 'USD' ? `${r.more.epsCurrency} ` : '$'}${r.more.eps.toFixed(2)}`), sort: (r) => r.more?.eps ?? null },
  { id: 'gross', label: 'Gross margin', group: 'Results', align: 'right', cell: (r) => pc(r.more?.grossMargin, 0), sort: (r) => r.more?.grossMargin ?? null },
  { id: 'net', label: 'Net margin', group: 'Results', align: 'right', cell: (r) => pc(r.more?.netMargin, 0), sort: (r) => r.more?.netMargin ?? null },
  { id: 'roe', label: 'ROE', group: 'Results', align: 'right', hint: 'Return on equity: profit as a share of shareholders’ money', cell: (r) => pc(r.more?.roe, 0), sort: (r) => r.more?.roe ?? null },
  { id: 'de', label: 'Debt / equity', group: 'Results', align: 'right', hint: 'Debt for every $1 of shareholders’ money', cell: (r) => num(r.more?.debtToEquity, 2), sort: (r) => r.more?.debtToEquity ?? null },

  { id: 'pe', label: 'P/E', group: 'Valuation', align: 'right', hint: 'Price ÷ earnings per share over the past year', cell: (r) => num(r.pe), sort: (r) => r.pe },
  { id: 'fpe', label: 'Forward P/E', group: 'Valuation', align: 'right', hint: 'Price ÷ next year’s expected earnings per share', cell: (r) => num(r.fwdPe), sort: (r) => r.fwdPe },
  { id: 'yield', label: 'Dividend yield', group: 'Valuation', align: 'right', cell: (r) => (r.more?.dividendYield ? pc(r.more.dividendYield) : dash), sort: (r) => r.more?.dividendYield ?? null },
  { id: 'beta', label: 'Beta', group: 'Valuation', align: 'right', hint: 'How much it swings with the market: 1.0 moves with it, 2.0 twice as much', cell: (r) => num(r.more?.beta, 2), sort: (r) => r.more?.beta ?? null },

  { id: 'consensus', label: 'Consensus', group: 'Analysts', cell: (r) => r.analyst?.consensus ?? dash, sort: (r) => r.analyst?.consensus ?? null },
  { id: 'target', label: 'Target', group: 'Analysts', align: 'right', hint: 'Average analyst price target, and the move to it', cell: (r) => (r.analyst?.target ? <span className="whitespace-nowrap">{usd(r.analyst.target)} {r.upside !== null && <Move v={r.upside} className="text-xs">({pctS(r.upside, 0)})</Move>}</span> : dash), sort: (r) => r.upside },
  { id: 'analysts', label: 'Analysts', group: 'Analysts', align: 'right', hint: 'How many analysts cover it', cell: (r) => r.more?.analystCount ?? dash, sort: (r) => r.more?.analystCount ?? null },

  { id: 'results', label: 'Next results', group: 'Dates', cell: (r) => (r.earnings ? <span className="whitespace-nowrap">{day(r.earnings.date)} <span className="text-xs text-muted">{when(r.earnings.date)}</span></span> : dash), sort: (r) => r.earnings?.date ?? null },
];

// What each column filters on.
const FILTERS: Record<string, Column['filter']> = {
  ticker: vals((r) => r.ticker),
  name: vals((r) => r.name),
  exposure: { kind: 'values', get: (r) => r.tags.filter((x) => x.kind !== 'watch').map((x) => x.label.split(' · ')[0]) },
  sector: vals((r) => r.sector),
  industry: vals((r) => r.industry),
  hq: vals((r) => r.more?.hq ?? r.country),
  price: rng((r) => r.price),
  day: rng((r) => r.dayPct, 'pct'),
  month: rng((r) => r.monthPct, 'pct'),
  ytd: rng((r) => r.more?.ytdPct, 'pct'),
  year: rng((r) => r.more?.yearPct, 'pct'),
  range52: rng((r) => {
    const lh = r.more?.week52 ?? r.yearLowHigh;
    return lh && r.price !== null && lh[1] > lh[0] ? (r.price - lh[0]) / (lh[1] - lh[0]) : null;
  }, 'pct'),
  mcap: rng((r) => r.marketCap, 'bn'),
  employees: rng((r) => r.more?.employees),
  revenue: rng((r) => r.more?.revenueUsd, 'bn'),
  revGrowth: rng((r) => r.more?.revenueGrowthTtm, 'pct'),
  revNext: rng((r) => r.more?.revenueGrowthNext, 'pct'),
  eps: rng((r) => r.more?.eps),
  gross: rng((r) => r.more?.grossMargin, 'pct'),
  net: rng((r) => r.more?.netMargin, 'pct'),
  roe: rng((r) => r.more?.roe, 'pct'),
  de: rng((r) => r.more?.debtToEquity),
  pe: rng((r) => r.pe),
  fpe: rng((r) => r.fwdPe),
  yield: rng((r) => r.more?.dividendYield, 'pct'),
  beta: rng((r) => r.more?.beta),
  consensus: vals((r) => r.analyst?.consensus),
  target: rng((r) => r.upside, 'pct'),
  analysts: rng((r) => r.more?.analystCount),
  results: vals((r) => (r.earnings ? new Date(`${r.earnings.date}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : null)),
};
for (const c of COLUMNS) c.filter = FILTERS[c.id];
COLUMNS.find((c) => c.id === 'exposure')!.sort = (r) => r.tags.filter((x) => x.kind !== 'watch').map((x) => x.label).join(', ') || null;

/** This list's own tags; drawn by the watchlist view, which knows them. */
COLUMNS.splice(2, 0, { id: 'tags', label: 'Tags', group: 'Basics', hint: 'Your own tags for this list', cell: () => null });

export const DEFAULT_COLUMNS = ['ticker', 'name', 'tags', 'price', 'day', 'month', 'mcap', 'pe', 'consensus', 'results'];
export const COLUMN_BY_ID = new Map(COLUMNS.map((c) => [c.id, c]));

export const UNIT = { pct: { label: '%', k: 0.01 }, num: { label: '', k: 1 }, bn: { label: '$bn', k: 1e9 } } as const;
