'use client';

// A small line chart in plain SVG: one or more series of % changes over time, a
// crosshair that snaps to the nearest day, and one tooltip listing every series.
// Colours: categorical slots from the dataviz reference palette (blue, orange, aqua,
// yellow), stepped separately for light and dark - see globals.css (--series-n).

import { useEffect, useMemo, useRef, useState } from 'react';
import { day } from './bits';

export interface Series {
  id: string;
  label: string;
  points: { date: string; value: number }[];
  /** 1-based palette slot. */
  slot: number;
  dashed?: boolean;
}

const fmtPct = (v: number) => `${v > 0 ? '+' : ''}${(v * 100).toFixed(1).replace('-', '−')}%`;

export function LineChart({
  series,
  height = 280,
  format = fmtPct,
  zeroLine = true,
  ariaLabel,
}: {
  series: Series[];
  height?: number;
  format?: (v: number) => string;
  zeroLine?: boolean;
  ariaLabel: string;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  // Draw at the real pixel width so text and lines stay the same size on any screen.
  const [W, setW] = useState(1000);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(320, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const pad = { l: 8, r: 64, t: 12, b: 26 };

  const { dates, xOf, yOf, ticks, yTicks } = useMemo(() => {
    const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort();
    const vals = series.flatMap((s) => s.points.map((p) => p.value));
    // Returns always show 0%; levels (zeroLine off) fit the data instead.
    let lo = vals.reduce((a, v) => Math.min(a, v), zeroLine ? 0 : Infinity);
    let hi = vals.reduce((a, v) => Math.max(a, v), zeroLine ? 0 : -Infinity);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) lo = hi = 0;
    if (hi - lo < 1e-9) hi = lo + 0.01;
    const span = hi - lo;
    lo -= span * 0.08;
    hi += span * 0.08;
    const t0 = Date.parse(dates[0] ?? '2026-01-01');
    const t1 = Date.parse(dates.at(-1) ?? '2026-01-02');
    const xOf = (d: string) => pad.l + ((Date.parse(d) - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
    const yOf = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const step = niceStep((hi - lo) / Math.max(3, Math.round(H / 60)));
    const yTicks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yTicks.push(Math.round(v / step) * step);
    const n = Math.min(Math.max(3, Math.floor(W / 140)), dates.length);
    const ticks = Array.from({ length: n }, (_, i) => dates[Math.round((i * (dates.length - 1)) / Math.max(1, n - 1))]);
    return { dates, xOf, yOf, ticks, yTicks };
  }, [series, H, W, pad.b, pad.l, pad.r, pad.t, zeroLine]);

  if (!dates.length) return <p className="text-sm text-muted">No data yet.</p>;

  const onMove = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    let bd = Infinity;
    dates.forEach((d, i) => {
      const dd = Math.abs(xOf(d) - x);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    setHover(best);
  };
  // Over more than a year, a day and month alone could be any of several.
  const long = Date.parse(dates.at(-1)!) - Date.parse(dates[0]) > 366 * 86_400_000;
  const fmtDay = (d: string) => day(d, { year: long });
  const hd = hover !== null ? dates[hover] : null;
  const valueAt = (s: Series, d: string) => {
    let v: number | null = null;
    for (const p of s.points) {
      if (p.date <= d) v = p.value;
      else break;
    }
    return v;
  };

  return (
    <figure ref={box} className="relative">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto select-none touch-none"
        role="img"
        aria-label={ariaLabel}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={yOf(v)} y2={yOf(v)} className={v === 0 && zeroLine ? 'stroke-rule-strong' : 'stroke-rule'} strokeWidth={1} />
            <text x={W - pad.r + 8} y={yOf(v) + 4} className="fill-muted text-[12px] num">
              {format(v)}
            </text>
          </g>
        ))}
        {ticks.map((d, i) => (
          <text key={d} x={xOf(d)} y={H - 6} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'} className="fill-muted text-[12px]">
            {fmtDay(d)}
          </text>
        ))}
        {series.map((s) => (
          <polyline
            key={s.id}
            fill="none"
            stroke={`var(--series-${s.slot})`}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeDasharray={s.dashed ? '5 4' : undefined}
            points={s.points.map((p) => `${xOf(p.date).toFixed(1)},${yOf(p.value).toFixed(1)}`).join(' ')}
          />
        ))}
        {series.map((s) => {
          const last = s.points.at(-1);
          if (!last) return null;
          return <circle key={s.id} cx={xOf(last.date)} cy={yOf(last.value)} r={4} fill={`var(--series-${s.slot})`} stroke="var(--card)" strokeWidth={2} />;
        })}
        {hd && (
          <g pointerEvents="none">
            <line x1={xOf(hd)} x2={xOf(hd)} y1={pad.t} y2={H - pad.b} className="stroke-ink-2" strokeWidth={1} />
            {series.map((s) => {
              const v = valueAt(s, hd);
              return v === null ? null : <circle key={s.id} cx={xOf(hd)} cy={yOf(v)} r={4} fill={`var(--series-${s.slot})`} stroke="var(--card)" strokeWidth={2} />;
            })}
          </g>
        )}
      </svg>
      {hd && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded border border-rule bg-card px-3 py-2 text-xs shadow-sm"
          style={{ left: `${Math.min(78, (xOf(hd) / W) * 100)}%` }}
        >
          <div className="text-muted mb-1">{fmtDay(hd)}</div>
          {series.map((s) => {
            const v = valueAt(s, hd);
            return (
              <div key={s.id} className="flex items-center gap-2">
                <span className="inline-block w-3 h-0.5" style={{ background: `var(--series-${s.slot})` }} />
                <span className="num font-semibold text-ink">{v === null ? '-' : format(v)}</span>
                <span className="text-muted">{s.label}</span>
              </div>
            );
          })}
        </div>
      )}
      {series.length > 1 && (
        <figcaption className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs text-ink-2">
          {series.map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 h-0.5" style={{ background: `var(--series-${s.slot})` }} />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}
