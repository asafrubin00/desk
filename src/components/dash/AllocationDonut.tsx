'use client';

// Two-ring allocation chart: groups on the inner ring, positions on the outer ring inside their group.
// Hover lifts and lights a segment; click (or Enter) opens its details beside the chart.
// Hand-drawn SVG so it matches the rest of the Desk and adds nothing to download.

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';

export interface DonutGroup {
  id: string;
  label: string;
  /** Any CSS colour, e.g. var(--series-1). Segments in the group are shades of it. */
  color: string;
}

export interface DonutSlice {
  id: string;
  group: string;
  label: string;
  /** Short text drawn on big segments, e.g. the ticker. */
  short: string;
  value: number;
  /** Extra lines for the centre readout on hover. */
  sub?: ReactNode;
  /** Thin red edge, e.g. more than 10% below cost. */
  warn?: boolean;
}

const C = 200; // centre of the 400 × 400 drawing
const RING_IN: [number, number] = [96, 122];
const RING_OUT: [number, number] = [130, 178];
const PAD = 0.012; // radians between segments
const TAU = Math.PI * 2;

const polar = (r: number, a: number) => [C + r * Math.cos(a - Math.PI / 2), C + r * Math.sin(a - Math.PI / 2)] as const;

function arc(r0: number, r1: number, a0: number, a1: number) {
  // A full circle can't be one arc, so stop just short of it.
  const end = Math.min(a1, a0 + TAU - 0.0001);
  const large = end - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = polar(r1, a0);
  const [x1, y1] = polar(r1, end);
  const [x2, y2] = polar(r0, end);
  const [x3, y3] = polar(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
}

const shade = (color: string, i: number, n: number) => {
  // First (biggest) segment in full colour, later ones mixed toward white so neighbours stay apart.
  const t = n <= 1 ? 0 : (i / (n - 1)) * 48;
  return `color-mix(in oklab, ${color} ${100 - t}%, white)`;
};

export function AllocationDonut({
  groups,
  slices,
  centre,
  money,
  details,
  legendExtra,
  ariaLabel,
}: {
  groups: DonutGroup[];
  slices: DonutSlice[];
  /** What the middle says when nothing is hovered. */
  centre: { label: string; value: string; sub?: string };
  money: (v: number) => string;
  /** The card shown when a segment is clicked. */
  details: (id: string) => ReactNode;
  /** Small text after each legend row, e.g. weight vs target. */
  legendExtra?: (id: string) => ReactNode;
  ariaLabel: string;
}) {
  const uid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const total = slices.reduce((a, s) => a + Math.max(0, s.value), 0);

  const layout = useMemo(() => {
    const out = [];
    let a = 0;
    for (const g of groups) {
      const items = slices.filter((s) => s.group === g.id && s.value > 0).sort((x, y) => y.value - x.value);
      const sum = items.reduce((t, s) => t + s.value, 0);
      if (sum <= 0) continue;
      const a0 = a;
      const segs = [];
      for (let i = 0; i < items.length; i++) {
        const span = total > 0 ? (items[i].value / total) * TAU : 0;
        segs.push({ ...items[i], a0: a, a1: a + span, color: shade(g.color, i, items.length) });
        a += span;
      }
      out.push({ ...g, sum, a0, a1: a, segs });
    }
    return out;
  }, [groups, slices, total]);

  const segs = layout.flatMap((g) => g.segs);
  const active = hover ?? picked;
  const activeGroup = layout.find((g) => g.id === active) ?? null;
  const activeSeg = segs.find((s) => s.id === active) ?? null;
  const groupOf = (id: string | null) => (id ? (layout.find((g) => g.id === id)?.id ?? segs.find((s) => s.id === id)?.group ?? null) : null);
  const litGroup = groupOf(active);

  useEffect(() => {
    if (!picked) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [picked]);

  if (!total) return <p className="text-sm text-muted py-10 text-center">Nothing priced to chart yet.</p>;

  const lift = (a0: number, a1: number, on: boolean) => {
    if (!on) return undefined;
    const m = (a0 + a1) / 2;
    return `translate(${(Math.sin(m) * 7).toFixed(2)}px, ${(-Math.cos(m) * 7).toFixed(2)}px)`;
  };
  const dim = (id: string, group: string) => active !== null && active !== id && !(activeGroup && activeGroup.id === group);
  const pick = (id: string) => setPicked((p) => (p === id ? null : id));
  const keys = (id: string) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick(id);
    }
  };
  const share = (v: number) => `${((v / total) * 100).toFixed(1)}%`;

  return (
    <div className="grid lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] gap-8 items-start donut-in">
      <div className="relative mx-auto w-full max-w-[440px] aspect-square">
        <svg viewBox="0 0 400 400" className="w-full h-full overflow-visible select-none" role="group" aria-label={ariaLabel} onMouseLeave={() => setHover(null)}>
          <defs>
            <mask id={`${uid}-sweep`}>
              <circle cx={C} cy={C} r="100" fill="none" stroke="white" strokeWidth="200" pathLength="100" strokeDasharray="100 100" transform={`rotate(-90 ${C} ${C})`} className="donut-sweep" />
            </mask>
            <radialGradient id={`${uid}-core`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--ink)" stopOpacity="0.06" />
              <stop offset="100%" stopColor="var(--ink)" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Instrument ring: a tick every 1%, a longer one every 10%, turning very slowly. */}
          <g className="donut-spin" style={{ transformOrigin: `${C}px ${C}px` }} aria-hidden>
            {Array.from({ length: 100 }, (_, i) => {
              const a = (i / 100) * TAU;
              const [x0, y0] = polar(190, a);
              const [x1, y1] = polar(i % 10 === 0 ? 198 : 193, a);
              return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--ink)" strokeOpacity={i % 10 === 0 ? 0.35 : 0.12} strokeWidth={i % 10 === 0 ? 1.2 : 0.8} />;
            })}
          </g>
          <circle cx={C} cy={C} r="90" fill={`url(#${uid}-core)`} aria-hidden />
          <circle cx={C} cy={C} r="88" fill="none" stroke="var(--ink)" strokeOpacity="0.08" strokeDasharray="2 4" aria-hidden />

          <g mask={`url(#${uid}-sweep)`}>
            {layout.map((g) => {
              const on = active === g.id || (activeSeg?.group === g.id && !hover) || hover === g.id;
              return (
                <path
                  key={g.id}
                  d={arc(RING_IN[0], RING_IN[1], g.a0 + PAD / 2, g.a1 - PAD / 2)}
                  fill={g.color}
                  fillOpacity={active && litGroup !== g.id ? 0.25 : 0.9}
                  className="donut-seg cursor-pointer outline-none"
                  style={{ transform: lift(g.a0, g.a1, on), filter: on ? `drop-shadow(0 0 10px ${g.color})` : undefined }}
                  tabIndex={0}
                  role="button"
                  aria-label={`${g.label}: ${money(g.sum)}, ${share(g.sum)}`}
                  aria-pressed={picked === g.id}
                  onMouseEnter={() => setHover(g.id)}
                  onFocus={() => setHover(g.id)}
                  onBlur={() => setHover(null)}
                  onClick={() => pick(g.id)}
                  onKeyDown={keys(g.id)}
                />
              );
            })}
            {segs.map((s) => {
              const on = active === s.id;
              const faded = dim(s.id, s.group);
              return (
                <g key={s.id}>
                  <path
                    d={arc(RING_OUT[0], RING_OUT[1], s.a0 + PAD / 2, s.a1 - PAD / 2)}
                    fill={s.color}
                    fillOpacity={faded ? 0.2 : 1}
                    className="donut-seg cursor-pointer outline-none"
                    style={{ transform: lift(s.a0, s.a1, on), filter: on ? `drop-shadow(0 0 14px ${s.color}) drop-shadow(0 0 4px ${s.color})` : undefined }}
                    tabIndex={0}
                    role="button"
                    aria-label={`${s.label}: ${money(s.value)}, ${share(s.value)}`}
                    aria-pressed={picked === s.id}
                    onMouseEnter={() => setHover(s.id)}
                    onFocus={() => setHover(s.id)}
                    onBlur={() => setHover(null)}
                    onClick={() => pick(s.id)}
                    onKeyDown={keys(s.id)}
                  />
                  {s.warn && (
                    <path d={arc(RING_OUT[1] + 2, RING_OUT[1] + 4, s.a0 + PAD, s.a1 - PAD)} fill="var(--bad)" fillOpacity={faded ? 0.25 : 0.8} className="donut-seg pointer-events-none" style={{ transform: lift(s.a0, s.a1, on) }} />
                  )}
                  {s.a1 - s.a0 > 0.32 && (
                    <text
                      {...(() => {
                        const [x, y] = polar((RING_OUT[0] + RING_OUT[1]) / 2, (s.a0 + s.a1) / 2);
                        return { x, y };
                      })()}
                      textAnchor="middle"
                      dominantBaseline="central"
                      className="pointer-events-none donut-seg"
                      style={{ transform: lift(s.a0, s.a1, on), fontSize: 11, fontWeight: 600, letterSpacing: '0.04em' }}
                      fill="white"
                      fillOpacity={faded ? 0.3 : 0.95}
                      stroke="rgb(0 0 0 / 0.35)"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {s.short}
                    </text>
                  )}
                </g>
              );
            })}
            {/* Halo arc outside the hovered segment. */}
            {activeSeg && (
              <path d={arc(RING_OUT[1] + 6, RING_OUT[1] + 8, activeSeg.a0 + PAD / 2, activeSeg.a1 - PAD / 2)} fill={activeSeg.color} className="donut-halo pointer-events-none" style={{ filter: `drop-shadow(0 0 6px ${activeSeg.color})` }} />
            )}
          </g>
        </svg>

        {/* Centre readout */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none" aria-live="polite">
          <div className="text-center max-w-[150px] donut-readout" key={active ?? 'all'}>
            {activeSeg ? (
              <>
                <div className="text-[11px] uppercase tracking-widest text-muted truncate">{activeSeg.short}</div>
                <div className="text-sm text-ink leading-tight mt-0.5 line-clamp-2">{activeSeg.label}</div>
                <div className="font-serif text-2xl text-ink mt-1 num">{money(activeSeg.value)}</div>
                <div className="text-xs text-ink-2 num">{share(activeSeg.value)} of total</div>
                {activeSeg.sub && <div className="text-xs mt-1">{activeSeg.sub}</div>}
              </>
            ) : activeGroup ? (
              <>
                <div className="text-[11px] uppercase tracking-widest text-muted">Group</div>
                <div className="text-sm text-ink leading-tight mt-0.5">{activeGroup.label}</div>
                <div className="font-serif text-2xl text-ink mt-1 num">{money(activeGroup.sum)}</div>
                <div className="text-xs text-ink-2 num">{share(activeGroup.sum)} · {activeGroup.segs.length} positions</div>
              </>
            ) : (
              <>
                <div className="text-[11px] uppercase tracking-widest text-muted">{centre.label}</div>
                <div className="font-serif text-3xl text-ink mt-1 num">{centre.value}</div>
                {centre.sub && <div className="text-xs text-muted mt-1">{centre.sub}</div>}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Right: legend, or the picked segment's details */}
      <div className="min-w-0">
        {picked && (activeSeg || activeGroup) && segs.some((s) => s.id === picked) ? (
          <div className="donut-readout">
            <button onClick={() => setPicked(null)} className="text-xs text-muted hover:text-ink mb-3">← All positions</button>
            {details(picked)}
          </div>
        ) : (
          <div className="space-y-5">
            {layout.map((g) => (
              <div key={g.id}>
                <button
                  className={`w-full flex items-baseline gap-2 text-left mb-1.5 ${active && litGroup !== g.id ? 'opacity-40' : ''} transition-opacity`}
                  onMouseEnter={() => setHover(g.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => pick(g.id)}
                >
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: g.color }} aria-hidden />
                  <span className="text-xs font-semibold uppercase tracking-wide text-ink-2 flex-1">{g.label}</span>
                  <span className="text-xs text-muted num">{share(g.sum)}</span>
                  <span className="text-xs text-ink num w-20 text-right">{money(g.sum)}</span>
                </button>
                <ul>
                  {g.segs.map((s) => (
                    <li key={s.id}>
                      <button
                        className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-sm transition-all ${active === s.id ? 'bg-paper' : 'hover:bg-paper/60'} ${dim(s.id, s.group) ? 'opacity-35' : ''}`}
                        onMouseEnter={() => setHover(s.id)}
                        onMouseLeave={() => setHover(null)}
                        onClick={() => pick(s.id)}
                      >
                        <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: s.color, boxShadow: active === s.id ? `0 0 8px ${s.color}` : undefined }} aria-hidden />
                        <span className="text-ink truncate flex-1">
                          {s.label} <span className="text-xs text-muted">{s.short}</span>
                          {s.warn && <span className="text-bad text-[10px] ml-1.5 align-middle" title="More than 10% below cost">−10%+</span>}
                        </span>
                        {legendExtra && <span className="text-xs text-muted whitespace-nowrap hidden sm:inline">{legendExtra(s.id)}</span>}
                        <span className="text-xs text-ink-2 num w-12 text-right">{share(s.value)}</span>
                        <span className="text-xs text-ink num w-20 text-right">{money(s.value)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p className="text-xs text-muted">Hover a segment or row to light it up; click for details. A red edge on a segment means more than 10% below cost.</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** The Table / Chart switch. */
export function ViewToggle({ view, onChange }: { view: 'table' | 'chart'; onChange: (v: 'table' | 'chart') => void }) {
  return (
    <div className="inline-flex rounded-full border border-rule p-0.5 text-xs" role="tablist" aria-label="View">
      {(['table', 'chart'] as const).map((v) => (
        <button key={v} role="tab" aria-selected={view === v} onClick={() => onChange(v)} className={`px-3 py-1 rounded-full capitalize transition-colors ${view === v ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>
          {v}
        </button>
      ))}
    </div>
  );
}
