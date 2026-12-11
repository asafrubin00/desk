'use client';

// Price history with range buttons and a hover readout. Plain SVG, no chart library.

import { useMemo, useState } from 'react';
import { ClipNote, RangeBar, resolveRange, useRange, type Preset } from '@/components/dash/RangePicker';

const RANGES = [
  { id: '1m', label: '1M', days: 31 },
  { id: '6m', label: '6M', days: 183 },
  { id: 'ytd', label: 'YTD', days: 0 },
  { id: '1y', label: '1Y', days: 366 },
  { id: '5y', label: '5Y', days: 5 * 366 },
] as const;

export function PriceChart({ points, currency }: { points: { date: string; close: number }[]; currency: string }) {
  const [picked, setPicked] = useRange('1y');
  const [hover, setHover] = useState<number | null>(null);
  const min = points[0]?.date ?? '';
  const end = points.at(-1)?.date ?? '';
  const presets: Preset[] = RANGES.map((r) => ({
    id: r.id,
    label: r.label,
    from: r.id === 'ytd' ? `${end.slice(0, 4)}-01-01` : end ? new Date(Date.parse(end) - r.days * 86_400_000).toISOString().slice(0, 10) : null,
    // Longer ranges only when there's roughly that much history.
    disabled: !points.length || (r.id !== 'ytd' && r.id !== '1m' && Date.parse(end) - Date.parse(min) <= (r.days - 20) * 86_400_000),
  }));
  const w = resolveRange(picked, presets, min, end, '1y');
  const shown = useMemo(() => points.filter((p) => p.date >= w.from && p.date <= w.to), [points, w.from, w.to]);
  const W = 800;
  const H = 240;
  if (points.length < 2) return <p className="text-sm text-muted py-16 text-center">No price history available.</p>;
  if (shown.length < 2)
    return (
      <div>
        <RangeBar presets={presets} picked={picked} onPick={setPicked} min={min} max={end} look="compact" className="justify-end" />
        <p className="text-sm text-muted py-16 text-center">Not enough trading days in that window. Try a longer one.</p>
      </div>
    );
  const closes = shown.map((p) => p.close);
  const lo = Math.min(...closes);
  const hi = Math.max(...closes);
  const x = (i: number) => (i / (shown.length - 1)) * W;
  const y = (c: number) => H - 8 - ((c - lo) / (hi - lo || 1)) * (H - 24);
  const line = shown.map((p, i) => `${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join(' ');
  // Measured from the last close before the window, like the portfolio and compare charts.
  const base = [...points].reverse().find((p) => p.date < shown[0].date)?.close ?? closes[0];
  const change = closes.at(-1)! / base - 1;
  const h = hover !== null ? shown[hover] : null;
  const sym = currency === 'USD' ? '$' : `${currency} `;
  const fmt = (n: number) => `${sym}${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="text-sm num">
          {h ? (
            <>
              <span className="text-ink">{fmt(h.close)}</span> <span className="text-muted">{fmtDate(h.date)}</span>
            </>
          ) : (
            <>
              <span className={change >= 0 ? 'text-good' : 'text-bad'}>{change >= 0 ? '+' : ''}{(change * 100).toFixed(1)}%</span>{' '}
              <span className="text-muted">{w.custom ? `from ${w.label}` : `over ${w.label === 'YTD' ? 'the year to date' : w.label === '5Y' && Date.parse(shown.at(-1)!.date) - Date.parse(shown[0].date) < 4.5 * 365 * 86_400_000 ? 'the history available' : w.label}`}</span>
            </>
          )}
        </p>
        <RangeBar presets={presets} picked={picked} onPick={setPicked} min={min} max={end} look="compact" className="ml-auto justify-end" />
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-60 touch-none"
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setHover(Math.max(0, Math.min(shown.length - 1, Math.round(((e.clientX - r.left) / r.width) * (shown.length - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
        role="img"
        aria-label={`Share price, ${w.label}`}
      >
        <defs>
          <linearGradient id="pc-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--series-1)" stopOpacity="0.28" />
            <stop offset="1" stopColor="var(--series-1)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={`0,${H} ${line} ${W},${H}`} fill="url(#pc-fill)" />
        <polyline points={line} fill="none" stroke="var(--series-1)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
        {h && hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--rule-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          </>
        )}
      </svg>
      <div className="flex justify-between text-[11px] text-muted mt-1 num">
        <span>{fmtDate(shown[0].date)}</span>
        <span>
          Low {fmt(lo)} · High {fmt(hi)}
        </span>
        <span>{fmtDate(shown.at(-1)!.date)}</span>
      </div>
      <ClipNote w={w} />
    </div>
  );
}
