'use client';

// A watchlist as a heatmap: tiles sized by market cap (or equal), coloured by the move over a chosen period.

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { CompanyRow } from '@/lib/server/companies';
import { squarify } from '@/lib/treemap';
import { pctS } from '../bits';

type Period = 'day' | 'month' | 'ytd' | 'year';
const PERIODS: { id: Period; label: string; scale: number }[] = [
  { id: 'day', label: 'Today', scale: 0.04 },
  { id: 'month', label: '1 month', scale: 0.15 },
  { id: 'ytd', label: 'YTD', scale: 0.4 },
  { id: 'year', label: '1 year', scale: 0.5 },
];

const moveOf = (r: CompanyRow, p: Period) => (p === 'day' ? r.dayPct : p === 'month' ? r.monthPct : p === 'ytd' ? (r.more?.ytdPct ?? null) : (r.more?.yearPct ?? null));

function fill(v: number | null, scale: number) {
  if (v === null) return 'var(--rule)';
  const t = Math.min(1, Math.abs(v) / scale);
  if (t < 0.03) return 'color-mix(in oklab, var(--rule-strong) 80%, var(--card))';
  return `color-mix(in oklab, ${v > 0 ? 'var(--good)' : 'var(--bad)'} ${Math.round(20 + 65 * t)}%, var(--card))`;
}

export function WatchHeatmap({ rows }: { rows: CompanyRow[] }) {
  const [period, setPeriod] = useState<Period>('day');
  const [size, setSize] = useState<'cap' | 'equal'>('cap');
  const [hover, setHover] = useState<{ r: CompanyRow; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const height = width < 640 ? Math.max(380, width * 1.1) : Math.min(520, Math.max(320, width * 0.4));
  const scale = PERIODS.find((p) => p.id === period)!.scale;

  const boxes = useMemo(() => {
    if (!width) return [];
    const caps = rows.map((r) => r.marketCap ?? 0).filter((c) => c > 0);
    const fallback = caps.length ? Math.min(...caps) : 1;
    return squarify(
      rows.map((r) => ({ value: size === 'equal' ? 1 : r.marketCap && r.marketCap > 0 ? r.marketCap : fallback, data: r })),
      0,
      0,
      width,
      height,
    );
  }, [rows, size, width, height]);

  return (
    <div className="px-4 py-4">
      <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
        <div className="inline-flex rounded-full border border-rule p-0.5" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.id} role="tab" aria-selected={period === p.id} onClick={() => setPeriod(p.id)} className={`px-3 py-1 rounded-full ${period === p.id ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="ml-auto inline-flex items-center gap-1 text-muted">
          Size by
          {(['cap', 'equal'] as const).map((k) => (
            <button key={k} onClick={() => setSize(k)} className={`px-2 py-0.5 rounded ${size === k ? 'bg-paper text-ink' : 'hover:text-ink'}`}>
              {k === 'cap' ? 'market cap' : 'equal'}
            </button>
          ))}
        </div>
      </div>
      <div ref={ref} className="relative w-full" style={{ height }} onMouseLeave={() => setHover(null)}>
        {boxes.map((b) => {
          const v = moveOf(b.data, period);
          const big = b.w > 70 && b.h > 44;
          return (
            <Link
              key={b.data.ticker}
              href={`/companies/${encodeURIComponent(b.data.ticker)}`}
              className="absolute overflow-hidden rounded-[3px] border border-card flex flex-col items-center justify-center text-center hover:brightness-110 hover:z-10 transition-[filter]"
              style={{ left: b.x, top: b.y, width: b.w, height: b.h, background: fill(v, scale) }}
              onMouseMove={(e) => {
                const r = ref.current!.getBoundingClientRect();
                setHover({ r: b.data, x: e.clientX - r.left, y: e.clientY - r.top });
              }}
              aria-label={`${b.data.name}: ${pctS(v)}`}
            >
              {b.w > 34 && b.h > 22 && <span className={`font-semibold text-ink leading-tight ${big ? 'text-sm' : 'text-[10px]'}`}>{b.data.ticker}</span>}
              {big && <span className="text-xs text-ink-2 num">{pctS(v)}</span>}
            </Link>
          );
        })}
        {hover && (
          <div className="pointer-events-none absolute z-20 rounded-md border border-rule-strong bg-card px-3 py-2 text-xs shadow-xl" style={{ left: Math.min(hover.x + 14, width - 220), top: hover.y + 14, width: 210 }}>
            <div className="text-ink font-medium truncate">{hover.r.name}</div>
            <div className="text-muted">{hover.r.ticker}{hover.r.sector ? ` · ${hover.r.sector}` : ''}</div>
            <div className="grid grid-cols-2 gap-x-3 mt-1.5 num">
              <span className="text-muted">Today</span><span className="text-right">{pctS(hover.r.dayPct)}</span>
              <span className="text-muted">1 month</span><span className="text-right">{pctS(hover.r.monthPct)}</span>
              <span className="text-muted">YTD</span><span className="text-right">{pctS(hover.r.more?.ytdPct)}</span>
              <span className="text-muted">1 year</span><span className="text-right">{pctS(hover.r.more?.yearPct)}</span>
            </div>
          </div>
        )}
      </div>
      <p className="text-xs text-muted mt-2">Full colour at ±{Math.round(scale * 100)}%. {size === 'cap' ? 'Tiles sized by market cap.' : 'All tiles the same size.'} Click a tile to open the company.</p>
    </div>
  );
}
