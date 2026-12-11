'use client';

// Compare: price performance on one chart (each line from the same start, so they can be
// read against each other) and the key numbers in one table.

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CompareCompany } from '@/lib/server/compare';
import { AddCompany } from '@/components/dash/AddCompany';
import { ClipNote, RangeBar, resolveRange, useRange, type Preset } from '@/components/dash/RangePicker';

const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)'];
const RANGES = [
  { id: '1m', label: '1M', days: 30 },
  { id: '6m', label: '6M', days: 182 },
  { id: 'ytd', label: 'YTD', days: 0 },
  { id: '1y', label: '1Y', days: 365 },
  { id: '5y', label: '5Y', days: 5 * 365 },
] as const;

type Fmt = 'usd' | 'pct' | 'x' | 'pp';
type Row = { key: string; label: string; fmt: Fmt; better: 'high' | 'low' | null; note?: string };
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: 'Size and valuation',
    rows: [
      { key: 'marketCap', label: 'Market cap', fmt: 'usd', better: null },
      { key: 'pe', label: 'P/E (last year)', fmt: 'x', better: 'low', note: "Share price ÷ last financial year's earnings per share" },
      { key: 'fwdPe', label: 'P/E (next year, estimate)', fmt: 'x', better: 'low', note: "Share price ÷ analysts' forecast earnings per share for next year" },
      { key: 'yield', label: 'Dividend yield', fmt: 'pct', better: null },
    ],
  },
  {
    title: 'Growth and profitability (latest financial year)',
    rows: [
      { key: 'revenue', label: 'Revenue', fmt: 'usd', better: null },
      { key: 'revenueGrowth', label: 'Revenue growth', fmt: 'pct', better: 'high' },
      { key: 'operatingMargin', label: 'Operating margin', fmt: 'pct', better: 'high', note: 'Operating profit ÷ revenue' },
      { key: 'netMargin', label: 'Net margin', fmt: 'pct', better: 'high', note: 'Net profit ÷ revenue' },
      { key: 'fcf', label: 'Free cash flow', fmt: 'usd', better: null, note: 'Operating cash flow less capital expenditure' },
      { key: 'fcfMargin', label: 'Free cash flow margin', fmt: 'pct', better: 'high' },
      { key: 'netCash', label: 'Net cash (debt)', fmt: 'usd', better: null, note: 'Cash and short-term investments less borrowings, at the latest balance sheet' },
    ],
  },
  {
    title: 'Share price',
    rows: [
      { key: 'day', label: 'Today', fmt: 'pct', better: null },
      { key: 'm1', label: '1 month', fmt: 'pct', better: null },
      { key: 'ytd', label: 'Year to date', fmt: 'pct', better: null },
      { key: 'y1', label: '1 year', fmt: 'pct', better: null },
      { key: 'y5', label: '5 years', fmt: 'pct', better: null },
      { key: 'upside', label: 'To analyst target', fmt: 'pct', better: null, note: 'Average 12-month analyst price target against today’s price' },
    ],
  },
];

const fmt = (v: number | null | undefined, f: Fmt) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  if (f === 'usd') {
    const a = Math.abs(v);
    const s = a >= 1e12 ? `$${(a / 1e12).toFixed(2)}tn` : a >= 1e9 ? `$${(a / 1e9).toFixed(a >= 100e9 ? 0 : 1)}bn` : `$${(a / 1e6).toFixed(0)}m`;
    return v < 0 ? `(${s})` : s;
  }
  if (f === 'x') return `${v.toFixed(1)}×`;
  if (f === 'pp') return `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)} pts`;
  return `${v >= 0 && f === 'pct' ? '' : ''}${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;
};
const diff = (a: number | null | undefined, b: number | null | undefined, f: Fmt) => {
  if (a === null || a === undefined || b === null || b === undefined) return '-';
  if (f === 'pct') return fmt(a - b, 'pp');
  if (f === 'x') return `${a - b >= 0 ? '+' : '−'}${Math.abs(a - b).toFixed(1)}×`;
  const s = fmt(Math.abs(a - b), 'usd');
  return `${a - b >= 0 ? '+' : '−'}${s}`;
};
const signed = new Set(['revenueGrowth', 'day', 'm1', 'ytd', 'y1', 'y5', 'upside']);

export function CompareView({ companies }: { companies: CompareCompany[] }) {
  const router = useRouter();
  const tickers = companies.map((c) => c.ticker);
  // Keep the chosen chart period when companies are added or taken off.
  const go = (list: string[]) => {
    const range = new URLSearchParams(window.location.search).get('range');
    const q = [list.length ? `t=${list.map(encodeURIComponent).join(',')}` : '', range ? `range=${encodeURIComponent(range)}` : ''].filter(Boolean).join('&');
    router.push(`/companies/compare${q ? `?${q}` : ''}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {companies.map((c, i) => (
          <span key={c.ticker} className="inline-flex items-center gap-2 rounded border border-rule-strong px-2.5 py-1 text-sm">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COLORS[i] }} />
            <Link href={`/companies/${encodeURIComponent(c.ticker)}`} className="text-ink hover:underline">{c.name}</Link>
            <span className="text-xs text-muted">{c.ticker}</span>
            <button onClick={() => go(tickers.filter((t) => t !== c.ticker))} className="text-muted hover:text-bad" aria-label={`Remove ${c.name}`}>×</button>
          </span>
        ))}
        {companies.length < 4 && (
          <div className="w-72">
            <AddCompany compact busy={false} placeholder="+ Add a company to compare" onAdd={(m) => go([...tickers, m.ticker.toUpperCase()])} />
          </div>
        )}
      </div>

      {companies.length === 0 && <p className="text-sm text-muted py-6">Add two or more companies to compare them.</p>}
      {companies.some((c) => c.error) && (
        <p className="text-sm text-caution">{companies.filter((c) => c.error).map((c) => `${c.ticker}: ${c.error}`).join(' ')}</p>
      )}

      {companies.length > 0 && (
        <>
          <ChartSection companies={companies} />
          <section className="bg-card border border-rule rounded-lg overflow-x-auto">
            <CompareTable companies={companies} />
          </section>
          <p className="text-xs text-muted">
            Figures from SEC filings (or an uploaded annual report), converted to US dollars where a company reports in another currency. Market cap and P/E from Nasdaq; P/E estimates from Zacks. Share prices about 15 minutes delayed. The highlighted figure in a row is the strongest where higher or lower is clearly better.
          </p>
        </>
      )}
    </div>
  );
}

function CompareTable({ companies }: { companies: CompareCompany[] }) {
  const two = companies.length === 2;
  const best = (r: Row) => {
    if (!r.better) return null;
    const vals = companies.map((c) => c.m[r.key]).filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v) && (r.key !== 'pe' && r.key !== 'fwdPe' ? true : v > 0));
    if (vals.length < 2) return null;
    return r.better === 'high' ? Math.max(...vals) : Math.min(...vals);
  };
  return (
    <table className="w-full text-sm min-w-[560px]">
      <thead className="text-xs text-muted border-b border-rule">
        <tr>
          <th className="sticky left-0 bg-card text-left font-medium px-5 py-2.5 w-40 sm:w-64" />
          {companies.map((c, i) => (
            <th key={c.ticker} className="text-right font-medium px-4 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-ink">
                <span className="inline-block w-2 h-2 rounded-full" style={{ background: COLORS[i] }} />
                {c.ticker}
              </span>
            </th>
          ))}
          {two && <th className="text-right font-medium px-5 py-2.5">Difference</th>}
        </tr>
      </thead>
      <tbody>
        <tr className="border-t border-rule">
          <td className="px-5 py-2 text-muted">Sector · country</td>
          {companies.map((c) => (
            <td key={c.ticker} className="px-4 py-2 text-right text-xs text-ink-2">{[c.sector, c.country].filter(Boolean).join(' · ') || '-'}</td>
          ))}
          {two && <td />}
        </tr>
        <tr className="border-t border-rule">
          <td className="px-5 py-2 text-muted">Analyst consensus</td>
          {companies.map((c) => (
            <td key={c.ticker} className="px-4 py-2 text-right text-ink">{c.consensus ?? '-'}</td>
          ))}
          {two && <td />}
        </tr>
        {GROUPS.map((g) => (
          <FragmentRows key={g.title} title={g.title} span={companies.length + (two ? 2 : 1)}>
            {g.rows.map((r) => {
              const b = best(r);
              return (
                <tr key={r.key} className="border-t border-rule">
                  <td className="px-5 py-2 text-ink-2" title={r.note}>
                    {r.label}
                    {r.note && <span className="text-muted"> ⓘ</span>}
                  </td>
                  {companies.map((c) => {
                    const v = c.m[r.key];
                    const isBest = b !== null && v === b;
                    const tone = signed.has(r.key) && v !== null && v !== undefined ? (v >= 0 ? 'text-good' : 'text-bad') : 'text-ink';
                    return (
                      <td key={c.ticker} className={`px-4 py-2 text-right num ${tone} ${isBest ? 'font-semibold' : ''}`}>
                        {isBest && <span className="text-accent mr-1" aria-label="strongest">●</span>}
                        {fmt(v, r.fmt)}
                      </td>
                    );
                  })}
                  {two && <td className="px-5 py-2 text-right num text-muted">{diff(companies[0].m[r.key], companies[1].m[r.key], r.fmt)}</td>}
                </tr>
              );
            })}
          </FragmentRows>
        ))}
        <FragmentRows title="Ours" span={companies.length + (two ? 2 : 1)}>
          <tr className="border-t border-rule">
            <td className="px-5 py-2 text-ink-2">Exposure</td>
            {companies.map((c) => (
              <td key={c.ticker} className="px-4 py-2 text-right text-xs text-ink-2">{c.exposure.join(' · ') || 'None'}</td>
            ))}
            {two && <td />}
          </tr>
          <tr className="border-t border-rule">
            <td className="px-5 py-2 text-ink-2">Next results</td>
            {companies.map((c) => (
              <td key={c.ticker} className="px-4 py-2 text-right text-ink-2">
                {c.nextResults ? new Date(`${c.nextResults}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '-'}
              </td>
            ))}
            {two && <td />}
          </tr>
          <tr className="border-t border-rule">
            <td className="px-5 py-2 text-ink-2">Financial year shown</td>
            {companies.map((c) => (
              <td key={c.ticker} className="px-4 py-2 text-right text-xs text-muted">{c.fyLabel ?? '-'}</td>
            ))}
            {two && <td />}
          </tr>
        </FragmentRows>
      </tbody>
    </table>
  );
}

function FragmentRows({ title, span, children }: { title: string; span: number; children: React.ReactNode }) {
  return (
    <>
      <tr className="border-t border-rule-strong">
        <td colSpan={span} className="px-5 pt-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{title}</td>
      </tr>
      {children}
    </>
  );
}

function PerfChart({ companies }: { companies: CompareCompany[] }) {
  const [picked, setPicked] = useRange('1y');
  const [hover, setHover] = useState<number | null>(null);
  const W = 800;
  const H = 260;
  const min = companies.map((c) => c.history[0]?.date).filter(Boolean).sort()[0] ?? '';
  const end = companies.map((c) => c.history.at(-1)?.date).filter(Boolean).sort().at(-1) ?? new Date().toISOString().slice(0, 10);
  const presets: Preset[] = RANGES.map((r) => ({ id: r.id, label: r.label, from: r.id === 'ytd' ? `${end.slice(0, 4)}-01-01` : new Date(Date.parse(end) - r.days * 86_400_000).toISOString().slice(0, 10) }));
  const w = resolveRange(picked, presets, min || end, end, '1y');

  const { dates, lines } = useMemo(() => {
    const from = w.from;
    // One date axis: every date any company traded; each line carries its last close forward.
    const all = [...new Set(companies.flatMap((c) => c.history.filter((p) => p.date >= from && p.date <= w.to).map((p) => p.date)))].sort();
    const lines = companies.map((c) => {
      const base = [...c.history].reverse().find((p) => p.date < from) ?? c.history.find((p) => p.date >= from);
      const map = new Map(c.history.map((p) => [p.date, p.close]));
      let last: number | null = null;
      return all.map((d) => {
        if (map.has(d)) last = map.get(d)!;
        return base && last !== null ? last / base.close - 1 : null;
      });
    });
    return { dates: all, lines };
  }, [companies, w.from, w.to]);

  if (dates.length < 2)
    return (
      <div>
        <RangeBar presets={presets} picked={picked} onPick={setPicked} min={min || end} max={end} look="compact" className="justify-end" />
        <p className="text-sm text-muted py-10 text-center">{min ? 'Not enough trading days in that window. Try a longer one.' : 'No price history available.'}</p>
      </div>
    );
  const vals = lines.flat().filter((v): v is number => v !== null);
  const lo = Math.min(0, ...vals);
  const hi = Math.max(0, ...vals);
  const x = (i: number) => (i / (dates.length - 1)) * W;
  const y = (v: number) => H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12);
  const path = (l: (number | null)[]) => l.map((v, i) => (v === null ? '' : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(' ');
  const hi_ = hover ?? dates.length - 1;
  const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const pct = (v: number | null) => (v === null ? '-' : `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 mb-2 text-sm">
        {companies.map((c, i) => (
          <span key={c.ticker} className="inline-flex items-center gap-1.5 num">
            <span className="inline-block w-3 h-0.5" style={{ background: COLORS[i] }} />
            <span className="text-ink-2">{c.ticker}</span>
            <span className={(lines[i][hi_] ?? 0) >= 0 ? 'text-good' : 'text-bad'}>{pct(lines[i][hi_])}</span>
          </span>
        ))}
        <span className="text-xs text-muted">{hover !== null ? fmtDate(dates[hover]) : w.custom ? `from ${w.label}` : `over ${w.label === 'YTD' ? 'the year to date' : w.label}`}</span>
        <RangeBar presets={presets} picked={picked} onPick={setPicked} min={min || end} max={end} look="compact" className="ml-auto justify-end" />
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-64 touch-none"
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(Math.max(0, Math.min(dates.length - 1, Math.round(((e.clientX - r.left) / r.width) * (dates.length - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Share price change, ${w.label}`}
      >
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--rule-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {lines.map((l, i) => (
          <polyline key={i} points={path(l)} fill="none" stroke={COLORS[i]} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--rule-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="flex justify-between text-[11px] text-muted mt-1 num">
        <span>{fmtDate(dates[0])}</span>
        <span>Each line starts at 0% on the first day shown</span>
        <span>{fmtDate(dates.at(-1)!)}</span>
      </div>
      <ClipNote w={w} />
    </div>
  );
}

// ---- What the chart shows ----

type Metric = { id: string; label: string; kind: 'price' | 'usd' | 'pct' | 'perShare'; get?: (v: Record<string, number | null>, prev: Record<string, number | null> | null) => number | null };
const ratioOf = (a: number | null | undefined, b: number | null | undefined) => (a !== null && a !== undefined && b ? a / b : null);
const METRICS: Metric[] = [
  { id: 'price', label: 'Share price performance', kind: 'price' },
  { id: 'revenue', label: 'Revenue', kind: 'usd', get: (v) => v.revenue ?? null },
  { id: 'growth', label: 'Revenue growth', kind: 'pct', get: (v, p) => (p ? ratioOf(v.revenue, p.revenue) !== null ? ratioOf(v.revenue, p.revenue)! - 1 : null : null) },
  { id: 'netIncome', label: 'Net income', kind: 'usd', get: (v) => v.netIncome ?? null },
  { id: 'fcf', label: 'Free cash flow', kind: 'usd', get: (v) => v.fcf ?? null },
  { id: 'opMargin', label: 'Operating margin', kind: 'pct', get: (v) => ratioOf(v.operatingIncome, v.revenue) },
  { id: 'netMargin', label: 'Net margin', kind: 'pct', get: (v) => ratioOf(v.netIncome, v.revenue) },
  { id: 'fcfMargin', label: 'Free cash flow margin', kind: 'pct', get: (v) => ratioOf(v.fcf, v.revenue) },
  { id: 'eps', label: 'Diluted EPS', kind: 'perShare', get: (v) => v.epsDiluted ?? null },
  { id: 'buybacks', label: 'Share buybacks', kind: 'usd', get: (v) => (v.buybacks !== null && v.buybacks !== undefined ? Math.abs(v.buybacks) : null) },
  { id: 'dividends', label: 'Dividends paid', kind: 'usd', get: (v) => (v.dividendsPaid !== null && v.dividendsPaid !== undefined ? Math.abs(v.dividendsPaid) : null) },
];

function ChartSection({ companies }: { companies: CompareCompany[] }) {
  const [metric, setMetric] = useState('price');
  const m = METRICS.find((x) => x.id === metric)!;
  return (
    <section className="bg-card border border-rule rounded-lg p-5">
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <label className="sr-only" htmlFor="cmp-metric">Chart</label>
        <select id="cmp-metric" value={metric} onChange={(e) => setMetric(e.target.value)} className="field-input px-2.5 py-1.5 text-sm font-medium">
          {METRICS.map((x) => (
            <option key={x.id} value={x.id}>{x.label}</option>
          ))}
        </select>
        {m.kind !== 'price' && <span className="text-xs text-muted">By financial year, in US dollars. Years are matched by the year they end in.</span>}
      </div>
      {m.kind === 'price' ? <PerfChart companies={companies} /> : <AnnualChart companies={companies} metric={m} />}
    </section>
  );
}

function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  if (out.at(-1)! < hi) out.push(out.at(-1)! + step);
  return out;
}

function AnnualChart({ companies, metric }: { companies: CompareCompany[]; metric: Metric }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Years as labelled by each company ("FY2025"), last eight.
  const years = useMemo(() => {
    const all = [...new Set(companies.flatMap((c) => c.annual.map((r) => r.label)))].sort();
    return all.slice(-8);
  }, [companies]);
  const valueAt = (c: CompareCompany, y: string) => {
    const i = c.annual.findIndex((r) => r.label === y);
    if (i < 0) return null;
    return metric.get!(c.annual[i].values, i > 0 ? c.annual[i - 1].values : null);
  };
  const vals = years.flatMap((y) => companies.map((c) => valueAt(c, y))).filter((v): v is number => v !== null && Number.isFinite(v));
  const fmtV = (v: number | null) => {
    if (v === null || !Number.isFinite(v)) return '-';
    if (metric.kind === 'pct') return `${v < 0 ? '−' : ''}${Math.abs(v * 100).toFixed(1)}%`;
    if (metric.kind === 'perShare') return `${v < 0 ? '−' : ''}$${Math.abs(v).toFixed(2)}`;
    return fmt(v, 'usd');
  };
  const axis = (v: number) => (metric.kind === 'pct' ? `${Math.round(v * 100)}%` : metric.kind === 'perShare' ? `$${v.toFixed(v % 1 ? 1 : 0)}` : fmt(v, 'usd').replace(/\.0(bn|tn)/, '$1'));

  const H = 280;
  const PAD = { top: 10, bottom: 26, left: 64, right: 8 };
  if (!vals.length)
    return (
      <div ref={ref}>
        <p className="text-sm text-muted py-12 text-center">No figures for this across the companies chosen.</p>
      </div>
    );
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const lo = ticks[0];
  const hi = ticks.at(-1)!;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo || 1)) * plotH;
  const group = years.length ? plotW / years.length : 0;
  const inner = Math.min(group * 0.75, 36 * companies.length);
  const barW = Math.max(2, (inner - 2 * (companies.length - 1)) / companies.length);

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setHover(null)}>
      <div className="flex flex-wrap gap-x-5 gap-y-1 mb-2 text-sm">
        {companies.map((c, i) => (
          <span key={c.ticker} className="inline-flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLORS[i] }} />
            <span className="text-ink-2">{c.ticker}</span>
          </span>
        ))}
      </div>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={`${metric.label} by financial year`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--rule-strong)' : 'var(--rule)'} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)">{axis(t)}</text>
            </g>
          ))}
          {years.map((yr, gi) => {
            const gx = PAD.left + gi * group + (group - inner) / 2;
            return (
              <g key={yr} onPointerEnter={() => setHover(gi)}>
                {hover === gi && <rect x={PAD.left + gi * group} y={PAD.top} width={group} height={plotH} fill="var(--rule)" opacity="0.5" />}
                {companies.map((c, ci) => {
                  const v = valueAt(c, yr);
                  if (v === null || !Number.isFinite(v)) return null;
                  const y0 = y(0);
                  const y1 = y(v);
                  return <rect key={c.ticker} x={gx + ci * (barW + 2)} y={Math.min(y0, y1)} width={barW} height={Math.max(1, Math.abs(y1 - y0))} rx="2" fill={COLORS[ci]} />;
                })}
                <text x={PAD.left + gi * group + group / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{yr}</text>
                <rect x={PAD.left + gi * group} y={PAD.top} width={group} height={plotH} fill="transparent" />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <div className="pointer-events-none absolute top-8 z-10 rounded-md border border-rule-strong bg-paper px-3 py-2 text-xs shadow-lg" style={PAD.left + (hover + 0.5) * group > width / 2 ? { right: width - (PAD.left + hover * group) + 8 } : { left: PAD.left + (hover + 1) * group + 8 }}>
          <p className="text-ink font-medium mb-1">{years[hover]}</p>
          {companies.map((c, i) => (
            <p key={c.ticker} className="flex items-center gap-2 whitespace-nowrap">
              <span className="inline-block w-2 h-2 rounded-sm" style={{ background: COLORS[i] }} />
              <span className="text-ink-2">{c.ticker}</span>
              <span className="ml-auto pl-4 text-ink">{fmtV(valueAt(c, years[hover]))}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
