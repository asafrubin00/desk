'use client';

// Our holdings as a heatmap: each box sized by how much we hold, coloured by the move
// today (or since bought). Grouped by bucket.

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { HeatItem } from '@/lib/server/heatmap';
import { squarify } from '@/lib/treemap';
import { cameBack, recall, remember } from '@/lib/nav-memory';

type Colour = 'day' | 'since';

import { money } from '@/components/dash/bits';
const pct = (n: number | null) => (n === null ? '-' : `${n >= 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(n !== 0 && Math.abs(n) < 0.1 ? 2 : 1)}%`);

/** Red to grey to green; full strength at ±3% for a day and ±30% since bought. */
function fill(v: number | null, cash: boolean, scale: number) {
  if (cash) return 'var(--input-bg)';
  if (v === null) return 'var(--rule)';
  const t = Math.min(1, Math.abs(v) / scale);
  if (t < 0.03) return 'color-mix(in oklab, var(--rule-strong) 80%, var(--card))';
  return `color-mix(in oklab, ${v > 0 ? 'var(--good)' : 'var(--bad)'} ${Math.round(18 + 62 * t)}%, var(--card))`;
}

export function Heatmap({ items, asOf, currency }: { items: HeatItem[]; asOf: string; currency: string }) {
  const usd0 = (n: number) => money(n, currency);
  const [colour, setColour] = useState<Colour>(() => (cameBack() ? recall<Colour>('heat:colour') ?? 'day' : 'day'));
  useEffect(() => remember('heat:colour', colour), [colour]);
  const [hover, setHover] = useState<{ it: HeatItem; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const shown = items;
  const height = width < 640 ? Math.max(520, width * 1.4) : Math.min(640, Math.max(420, width * 0.48));
  const scale = colour === 'day' ? 0.03 : 0.3;
  const valOf = (i: HeatItem) => (colour === 'day' ? i.dayPct : i.sincePct);

  const layout = useMemo(() => {
    if (!width) return [];
    const groups = new Map<string, HeatItem[]>();
    for (const i of shown) groups.set(i.group, [...(groups.get(i.group) ?? []), i]);
    const outer = squarify([...groups].map(([g, list]) => ({ value: list.reduce((a, i) => a + i.value, 0), data: g })), 0, 0, width, height);
    return outer.map((g) => {
      const head = g.h > 40 && g.w > 70 ? 18 : 0;
      const pad = 2;
      return { g, head, boxes: squarify(groups.get(g.data)!.map((i) => ({ value: i.value, data: i })), g.x + pad, g.y + head + pad, g.w - 2 * pad, g.h - head - 2 * pad) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, items]);

  const total = shown.reduce((a, i) => a + i.value, 0);
  const invested = shown.filter((i) => !i.cash);
  const dayUsd = invested.reduce((a, i) => a + (i.dayChange ?? 0), 0);
  const prevTotal = invested.reduce((a, i) => a + i.value - (i.dayChange ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex gap-1" role="group" aria-label="Colour by">
          {(
            [
              ['day', 'Today'],
              ['since', 'Since bought'],
            ] as const
          ).map(([c, l]) => (
            <button key={c} onClick={() => setColour(c)} aria-pressed={colour === c} className={`px-2.5 py-1 rounded text-xs ${colour === c ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink'}`}>
              {l}
            </button>
          ))}
        </div>
        <div className="text-sm num text-ink-2">
          {usd0(total)}
          <span className="text-muted"> held · today </span>
          <span className={dayUsd >= 0 ? 'text-good' : 'text-bad'}>
            {dayUsd >= 0 ? '+' : '−'}
            {usd0(Math.abs(dayUsd))} ({pct(prevTotal > 0 ? dayUsd / prevTotal : null)})
          </span>
        </div>
        <Legend scale={scale} />
      </div>

      <div ref={ref} className="relative rounded-lg overflow-hidden border border-rule bg-paper" style={{ height: width ? height : 480 }} onMouseLeave={() => setHover(null)}>
        {layout.map(({ g, head, boxes }) => (
          <div key={g.data}>
            {head > 0 && (
              <div className="absolute text-[11px] uppercase tracking-wide text-ink-2 font-semibold px-2 truncate" style={{ left: g.x, top: g.y + 2, width: g.w }}>
                {g.data}
              </div>
            )}
            {boxes.map((b) => {
              const it = b.data;
              const v = valOf(it);
              const big = b.w > 90 && b.h > 56;
              const mid = b.w > 44 && b.h > 28;
              return (
                <Link
                  key={it.ticker}
                  href={it.cash ? '/portfolio' : `/companies/${encodeURIComponent(it.ticker)}`}
                  className="absolute flex flex-col items-center justify-center text-center overflow-hidden border border-paper hover:brightness-125 transition-[filter]"
                  style={{ left: b.x, top: b.y, width: b.w, height: b.h, background: fill(v, it.cash, scale) }}
                  onMouseMove={(e) => {
                    const r = ref.current!.getBoundingClientRect();
                    setHover({ it, x: e.clientX - r.left, y: e.clientY - r.top });
                  }}
                  aria-label={`${it.name}: ${usd0(it.value)}, ${colour === 'day' ? 'today' : 'since bought'} ${pct(v)}`}
                >
                  {mid && <span className={`${big ? 'text-base' : 'text-[11px]'} font-semibold text-ink leading-tight truncate max-w-full px-1`}>{it.cash ? it.name : it.ticker}</span>}
                  {mid && !it.cash && <span className={`${big ? 'text-sm' : 'text-[10px]'} num text-ink leading-tight`}>{pct(v)}</span>}
                  {big && <span className="text-[11px] num text-ink-2">{usd0(it.value)}</span>}
                </Link>
              );
            })}
          </div>
        ))}
        {hover && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-rule-strong bg-card px-3 py-2 text-xs shadow-xl w-56"
            style={{ left: Math.min(hover.x + 14, width - 230), top: Math.min(hover.y + 14, height - 110) }}
          >
            <p className="text-ink font-medium">{hover.it.name}</p>
            <p className="text-muted mb-1">{hover.it.cash ? hover.it.group : `${hover.it.ticker} · ${hover.it.group}`}</p>
            <Line label="Value" v={usd0(hover.it.value)} />
            <Line label="Share of what's shown" v={`${((hover.it.value / total) * 100).toFixed(1)}%`} />
            {!hover.it.cash && (
              <>
                <Line label="Today" v={`${pct(hover.it.dayPct)}${hover.it.dayChange !== null ? ` (${hover.it.dayChange >= 0 ? '+' : '−'}${usd0(Math.abs(hover.it.dayChange))})` : ''}`} />
                <Line label="Since we bought" v={pct(hover.it.sincePct)} />
              </>
            )}
          </div>
        )}
      </div>
      <p className="text-xs text-muted">
        Box size is the value held, in {currency}. Colour is the move on the latest trading day (Friday&apos;s at weekends), or since bought. Prices about 15 minutes delayed; updated{' '}
        <span suppressHydrationWarning>{new Date(asOf).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}</span>.
      </p>
    </div>
  );
}

function Line({ label, v }: { label: string; v: string }) {
  return (
    <p className="flex justify-between gap-3 num">
      <span className="text-muted">{label}</span>
      <span className="text-ink">{v}</span>
    </p>
  );
}

function Legend({ scale }: { scale: number }) {
  const steps = [-1, -0.5, -0.15, 0, 0.15, 0.5, 1];
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-muted num ml-auto">
      <span>{pct(-scale)}</span>
      <div className="flex">
        {steps.map((s) => (
          <span key={s} className="inline-block w-5 h-2.5" style={{ background: fill(s === 0 ? 0 : s * scale, false, scale) }} />
        ))}
      </div>
      <span>{pct(scale)}</span>
    </div>
  );
}
