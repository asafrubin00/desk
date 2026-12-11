// Small building blocks shared by the dashboards. Server- and client-safe.

import type { ReactNode } from 'react';

export const usd = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '-'
    : `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const signedUsd = (n: number | null | undefined, digits = 0) =>
  n === null || n === undefined || !Number.isFinite(n) ? '-' : `${n > 0 ? '+' : ''}${usd(n, digits)}`;

const SYMBOL: Record<string, string> = { USD: '$', GBP: '£', EUR: '€', ZAR: 'R', CHF: 'CHF ', JPY: '¥' };

/** An amount in any currency: £1,234 or EUR 1,234 for currencies without a symbol here. */
export const money = (n: number | null | undefined, ccy = 'USD', digits = 0) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '-'
    : `${n < 0 ? '−' : ''}${SYMBOL[ccy] ?? `${ccy} `}${Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const signedMoney = (n: number | null | undefined, ccy = 'USD', digits = 0) =>
  n === null || n === undefined || !Number.isFinite(n) ? '-' : `${n > 0 ? '+' : ''}${money(n, ccy, digits)}`;

export const zar = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n)
    ? '-'
    : `R${n >= 1e6 ? `${(n / 1e6).toFixed(2)}m` : Math.round(n).toLocaleString('en-GB')}`;

export const pctS = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined || !Number.isFinite(n) ? '-' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(digits).replace('-', '−')}%`;

export const pct0 = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined || !Number.isFinite(n) ? '-' : `${(n * 100).toFixed(digits)}%`;

// Dates are formatted by hand: Node and browsers disagree on details ("Sep" vs "Sept"),
// which would break hydration of client components.
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const day = (iso: string | null | undefined, opts: { year?: boolean; weekday?: boolean } = {}) => {
  if (!iso) return '-';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return `${opts.weekday ? WD[d.getUTCDay()] + ' ' : ''}${d.getUTCDate()} ${MO[d.getUTCMonth()]}${opts.year ? ' ' + d.getUTCFullYear() : ''}`;
};

export const daysUntil = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export function when(iso: string) {
  const n = daysUntil(iso);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n < 0) return `${-n} days ago`;
  if (n < 7) return `in ${n} days`;
  return `in ${Math.round(n / 7)} week${Math.round(n / 7) === 1 ? '' : 's'}`;
}

/** Green for up, red for down, plain for zero/unknown. */
export function Move({ v, children, className = '' }: { v: number | null | undefined; children: ReactNode; className?: string }) {
  const c = v === null || v === undefined || Math.abs(v) < 1e-9 ? 'text-ink-2' : v > 0 ? 'text-good' : 'text-bad';
  return <span className={`num ${c} ${className}`}>{children}</span>;
}

export function Stat({ label, value, sub, hint }: { label: string; value: ReactNode; sub?: ReactNode; hint?: string }) {
  return (
    <div className="bg-card border border-rule rounded-lg px-5 py-4 min-w-0" title={hint}>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-serif text-[28px] leading-tight text-ink mt-1 num truncate">{value}</div>
      {sub && <div className="text-sm mt-1 truncate">{sub}</div>}
    </div>
  );
}

export function Panel({ title, aside, children, className = '', id }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`bg-card border border-rule rounded-lg p-5 min-w-0 scroll-mt-28 ${className}`}>
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-3 mb-4">
          {title && <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">{title}</h2>}
          {aside && <div className="text-xs text-muted text-right">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone = 'plain', children, title }: { tone?: 'plain' | 'good' | 'bad' | 'caution' | 'accent'; children: ReactNode; title?: string }) {
  const t = {
    plain: 'bg-paper text-ink-2 border-rule',
    good: 'bg-paper text-good border-rule',
    bad: 'bg-material-bg text-bad border-transparent',
    caution: 'bg-caution-bg text-caution border-transparent',
    accent: 'bg-paper text-accent border-rule',
  }[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${t}`}>
      {children}
    </span>
  );
}

/** A bar showing where we are against a target. */
export function TargetBar({ value, target, max }: { value: number; target: number; max?: number }) {
  const m = max ?? Math.max(value, target) * 1.4;
  const w = Math.min(100, (value / m) * 100);
  const t = Math.min(100, (target / m) * 100);
  return (
    <div className="relative h-2 rounded-full bg-paper border border-rule overflow-hidden" aria-hidden>
      <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${w}%`, background: 'var(--series-1)' }} />
      <div className="absolute inset-y-[-2px] w-0.5 bg-ink" style={{ left: `${t}%` }} />
    </div>
  );
}

export function Explain({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted leading-relaxed">{children}</p>;
}

/** Nasdaq.com page with the analyst ratings and price targets we show. */
export const analystUrl = (ticker: string) => `https://www.nasdaq.com/market-activity/stocks/${encodeURIComponent(ticker.toLowerCase())}/analyst-research`;

