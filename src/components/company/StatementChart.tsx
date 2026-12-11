'use client';

// Statements chart: income statement, balance sheet and cash flow by year or quarter,
// with series that switch on and off, range buttons and a slider. Plain SVG.

import { useEffect, useMemo, useRef, useState } from 'react';
import { STATEMENT_SERIES, STATEMENT_TABS, type StatementChartData, type StatementTab } from '@/lib/statement-chart';

const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];
const RANGES = [
  { id: '1Y', years: 1 },
  { id: '3Y', years: 3 },
  { id: '5Y', years: 5 },
  { id: '10Y', years: 10 },
  { id: 'ALL', years: Infinity },
] as const;
type RangeId = (typeof RANGES)[number]['id'];
type Mode = 'annual' | 'quarterly';

const H = 260;
const PAD = { top: 12, right: 8, bottom: 26, left: 56 };

function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  if (out.at(-1)! < hi) out.push(out.at(-1)! + step);
  return out;
}

function short(n: number, sym: string, dp = 1): string {
  const a = Math.abs(n);
  const [d, u] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
  const s = (a / d).toLocaleString('en-US', { maximumFractionDigits: dp });
  return `${n < 0 ? '−' : ''}${sym}${s}${u}`;
}

/** A bar rounded at its data end and square at the baseline. */
function barPath(x: number, w: number, y0: number, y1: number): string {
  const h = Math.abs(y1 - y0);
  const r = Math.min(4, w / 2, h);
  if (h < 0.5) return '';
  if (y1 < y0) {
    // positive: rounded top
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  }
  return `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

type Win = { from: number; to: number; range: RangeId | 'custom' };

function defaultWindow(n: number, mode: Mode): Win {
  const years = mode === 'annual' ? 10 : 3;
  const k = years * (mode === 'annual' ? 1 : 4);
  return n <= k ? { from: 0, to: n - 1, range: 'ALL' } : { from: n - k, to: n - 1, range: years === 10 ? '10Y' : '3Y' };
}

export function StatementChart({ data }: { data: StatementChartData }) {
  const [tab, setTab] = useState<StatementTab>('income');
  const [mode, setMode] = useState<Mode>('annual');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const periods = mode === 'annual' ? data.annual : data.quarterly;
  const n = periods.length;
  const [win, setWin] = useState<Win>(() => defaultWindow(data.annual.length, 'annual'));
  const [ref, width] = useWidth();

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    setWin(defaultWindow((m === 'annual' ? data.annual : data.quarterly).length, m));
    setHover(null);
  };
  const pickRange = (id: RangeId) => {
    const r = RANGES.find((x) => x.id === id)!;
    const k = r.years === Infinity ? n : r.years * (mode === 'annual' ? 1 : 4);
    setWin({ from: Math.max(0, n - k), to: n - 1, range: id });
  };

  // Series with any data at all in this view; colour follows the series, not its position among those shown.
  const series = STATEMENT_SERIES[tab].map((s, i) => ({ ...s, color: COLORS[i], has: periods.some((p) => p.v[s.key] !== null && p.v[s.key] !== undefined) }));
  const active = series.filter((s) => s.has && !hidden.has(`${tab}:${s.key}`));
  const shown = periods.slice(win.from, win.to + 1);
  const sym = data.currency === 'USD' ? '$' : `${data.currency} `;

  const scale = useMemo(() => {
    const vals = shown.flatMap((p) => active.map((s) => p.v[s.key])).filter((v): v is number => v !== null && v !== undefined);
    const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
    return { lo: ticks[0], hi: ticks.at(-1)!, ticks };
  }, [shown, active]);

  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + ((scale.hi - v) / (scale.hi - scale.lo || 1)) * plotH;
  const group = shown.length ? plotW / shown.length : 0;
  const inner = Math.min(group * 0.72, 44 * Math.max(1, active.length) + 2 * (active.length - 1));
  const barW = active.length ? Math.max(1, (inner - 2 * (active.length - 1)) / active.length) : 0;
  const labelEvery = Math.max(1, Math.ceil(shown.length / Math.max(1, Math.floor(plotW / 64))));
  const h = hover !== null ? shown[hover] : null;

  const tabs = (
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Statement">
      {STATEMENT_TABS.map((t) => (
        <button
          key={t.key}
          role="tab"
          aria-selected={tab === t.key}
          onClick={() => setTab(t.key)}
          className={`px-3 py-1.5 rounded text-sm ${tab === t.key ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink'}`}
        >
          {t.label}
        </button>
      ))}
      <span className="ml-auto self-center text-xs text-muted">Currency in {data.currency}</span>
    </div>
  );

  return (
    <div>
      {tabs}

      <div className="flex flex-wrap items-center gap-2 mt-4">
        {series.filter((s) => s.has).map((s) => {
          const off = hidden.has(`${tab}:${s.key}`);
          return (
            <button
              key={s.key}
              aria-pressed={!off}
              onClick={() =>
                setHidden((x) => {
                  const next = new Set(x);
                  if (off) next.delete(`${tab}:${s.key}`);
                  else if (active.length > 1) next.add(`${tab}:${s.key}`);
                  return next;
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${off ? 'border-rule text-muted' : 'border-rule-strong text-ink'}`}
              title={off ? 'Show' : 'Hide'}
            >
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: off ? 'transparent' : s.color, outline: `1.5px solid ${s.color}`, outlineOffset: -1.5 }} />
              {s.label}
            </button>
          );
        })}

        <div className="ml-auto flex flex-wrap items-center gap-1">
          {(['annual', 'quarterly'] as const).map((m) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              disabled={m === 'quarterly' && !data.quarterly.length}
              title={m === 'quarterly' && !data.quarterly.length ? data.quarterlyNote ?? '' : undefined}
              className={`px-2.5 py-1 rounded text-xs ${mode === m ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink disabled:opacity-35 disabled:cursor-not-allowed'}`}
            >
              {m === 'annual' ? 'Annual' : 'Quarterly'}
            </button>
          ))}
          <span className="w-px h-4 bg-rule-strong mx-1" aria-hidden />
          {RANGES.map((r) => {
            const k = r.years * (mode === 'annual' ? 1 : 4);
            const ok = r.id === 'ALL' || k < n || (r.id === '1Y' && n >= 1);
            return (
              <button
                key={r.id}
                disabled={!ok}
                onClick={() => pickRange(r.id)}
                className={`px-2 py-1 rounded text-xs ${win.range === r.id ? 'bg-ink text-paper font-medium' : 'text-ink-2 hover:text-ink disabled:opacity-30'}`}
              >
                {r.id}
              </button>
            );
          })}
        </div>
      </div>

      <div ref={ref} className="relative mt-3" onPointerLeave={() => setHover(null)}>
        {width > 0 && shown.length > 0 && (
          <svg width={width} height={H} role="img" aria-label={`${STATEMENT_TABS.find((t) => t.key === tab)!.label}, ${mode}, ${shown[0].label} to ${shown.at(-1)!.label}`}>
            {scale.ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--rule-strong)' : 'var(--rule)'} strokeWidth="1" />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="var(--muted)" className="num">
                  {short(t, '', 0)}
                </text>
              </g>
            ))}
            {shown.map((p, i) => {
              const gx = PAD.left + i * group + (group - inner) / 2;
              return (
                <g key={p.end}>
                  {hover === i && <rect x={PAD.left + i * group} y={PAD.top} width={group} height={plotH} fill="var(--rule)" opacity="0.5" />}
                  {active.map((s, j) => {
                    const v = p.v[s.key];
                    if (v === null || v === undefined) return null;
                    return <path key={s.key} d={barPath(gx + j * (barW + 2), barW, y(0), y(v))} fill={s.color} />;
                  })}
                  {i % labelEvery === (shown.length - 1) % labelEvery && (
                    <text
                      x={Math.min(Math.max(PAD.left + i * group + group / 2, PAD.left + 24), width - PAD.right - 24)}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize="11"
                      fill="var(--muted)"
                      className="num"
                    >
                      {p.label}
                    </text>
                  )}
                  <rect
                    x={PAD.left + i * group}
                    y={PAD.top}
                    width={group}
                    height={plotH}
                    fill="transparent"
                    onPointerEnter={() => setHover(i)}
                    onPointerDown={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
        )}
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-2 z-10 rounded-md border border-rule-strong bg-paper px-3 py-2 text-xs shadow-lg"
            style={PAD.left + (hover + 0.5) * group > width / 2 ? { right: width - (PAD.left + hover * group) + 8 } : { left: PAD.left + (hover + 1) * group + 8 }}
          >
            <p className="text-ink font-medium mb-1">{mode === 'annual' ? `Year to ${new Date(`${h.end}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : `Quarter to ${new Date(`${h.end}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`}</p>
            {active.map((s) => (
              <p key={s.key} className="flex items-center gap-2 num whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-sm" style={{ background: s.color }} />
                <span className="text-ink-2">{s.label}</span>
                <span className="ml-auto pl-4 text-ink">{h.v[s.key] === null || h.v[s.key] === undefined ? 'not reported' : short(h.v[s.key]!, sym, 2)}</span>
              </p>
            ))}
          </div>
        )}
      </div>

      {n > 1 && (
        <div className="mt-2" style={{ paddingLeft: PAD.left, paddingRight: PAD.right }}>
          <div className="dual-range relative h-5">
            <div className="absolute top-1/2 -translate-y-1/2 inset-x-0 h-1 rounded-full bg-rule-strong" />
            <div
              className="absolute top-1/2 -translate-y-1/2 h-1 rounded-full bg-link"
              style={{ left: `${(win.from / (n - 1)) * 100}%`, right: `${100 - (win.to / (n - 1)) * 100}%` }}
            />
            <input
              type="range"
              min={0}
              max={n - 1}
              value={win.from}
              aria-label="First period shown"
              onChange={(e) => setWin((w) => ({ from: Math.min(Number(e.target.value), w.to), to: w.to, range: 'custom' }))}
            />
            <input
              type="range"
              min={0}
              max={n - 1}
              value={win.to}
              aria-label="Last period shown"
              onChange={(e) => setWin((w) => ({ from: w.from, to: Math.max(Number(e.target.value), w.from), range: 'custom' }))}
            />
          </div>
          <div className="flex justify-between text-[11px] text-muted num mt-1">
            <span>{periods[0].label}</span>
            {n > 4 && <span>{periods[Math.floor((n - 1) / 2)].label}</span>}
            <span>{periods[n - 1].label}</span>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted">
        <span>From {data.source}{mode === 'quarterly' ? '. A fourth quarter not reported on its own is the full year less the first nine months.' : '.'}</span>
        {data.notes.map((t) => <span key={t}>{t}</span>)}
        <button onClick={() => setTable((t) => !t)} className="ml-auto text-link">{table ? 'Hide table' : 'Show as table'}</button>
      </div>

      {table && (
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-sm num">
            <thead className="text-xs text-muted border-b border-rule">
              <tr>
                <th className="text-left font-medium py-1.5 pr-3">{data.currency}</th>
                {shown.map((p) => <th key={p.end} className="text-right font-medium py-1.5 px-2 whitespace-nowrap">{p.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {series.filter((s) => s.has).map((s) => (
                <tr key={s.key} className="border-t border-rule">
                  <td className="py-1.5 pr-3 text-ink-2 whitespace-nowrap">{s.label}</td>
                  {shown.map((p) => <td key={p.end} className="text-right py-1.5 px-2 whitespace-nowrap">{p.v[s.key] === null || p.v[s.key] === undefined ? '-' : short(p.v[s.key]!, '', 2)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
