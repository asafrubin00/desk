'use client';

// The Spidergram (five axes, each scored by six checks shown beside it) and the fair value
// bar: today's price against the Desk's cash flow value, with 20% bands either side.

import { useState } from 'react';
import Link from 'next/link';
import type { Axis, FairValue, Insight, ModelInputs } from '@/lib/calc/insight';
import { impliedGrowth, modelValue } from '@/lib/calc/insight';

const N = 6; // checks per axis

/** Colour of the whole shape by total score, red through amber to green. */
function shapeColour(total: number) {
  const t = total / (5 * N);
  return t >= 0.6 ? 'var(--good)' : t >= 0.4 ? 'var(--caution)' : 'var(--bad)';
}

export function Spidergram({ axes, size = 300, active, onPick, small = false }: { axes: Axis[]; size?: number; active?: string | null; onPick?: (k: Axis['key']) => void; small?: boolean }) {
  const c = size / 2;
  const r = size / 2 - 44;
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
  const pt = (i: number, v: number) => [c + Math.cos(ang(i)) * r * v, c + Math.sin(ang(i)) * r * v] as const;
  const ring = (v: number) => axes.map((_, i) => pt(i, v).join(',')).join(' ');
  const total = axes.reduce((a, x) => a + x.score, 0);
  const col = shapeColour(total);
  // A score of 0 still shows a sliver, so the shape never collapses to a point.
  const shape = axes.map((a, i) => pt(i, Math.max(a.score, 0.25) / N).join(',')).join(' ');
  return (
    <svg viewBox={`${small ? -84 : -56} 0 ${size + (small ? 168 : 112)} ${size}`} className="w-full max-w-[400px] mx-auto" role="img" aria-label={`Spidergram: ${axes.map((a) => `${a.label} ${a.score} of ${N}`).join(', ')}`}>
      {[1, 2, 3, 4, 5, 6].map((k) => (
        <polygon key={k} points={ring(k / N)} fill="none" stroke="var(--rule-strong)" strokeWidth={k === N ? 1.2 : 0.6} />
      ))}
      {axes.map((_, i) => {
        const [x, y] = pt(i, 1);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="var(--rule-strong)" strokeWidth={0.6} />;
      })}
      <polygon points={shape} fill={col} fillOpacity={0.28} stroke={col} strokeWidth={2} strokeLinejoin="round" />
      {axes.map((a, i) => {
        const [x, y] = pt(i, a.score / N);
        return <circle key={a.key} cx={x} cy={y} r={3} fill={col} />;
      })}
      {axes.map((a, i) => {
        const [x, y] = pt(i, 1.2);
        const anchor = Math.abs(x - c) < 8 ? 'middle' : x > c ? 'start' : 'end';
        const on = active === a.key;
        return (
          <g key={a.key} onClick={() => onPick?.(a.key)} className={onPick ? 'cursor-pointer' : ''}>
            <text x={x} y={y - 4} textAnchor={anchor} fontSize={small ? 15 : 12} fill={on ? 'var(--ink)' : 'var(--ink-2)'} fontWeight={on ? 600 : 400}>
              {small ? a.label.split(' ')[0] : a.label}
            </text>
            <text x={x} y={y + 11} textAnchor={anchor} fontSize={small ? 13 : 11} fill="var(--muted)" className="num">
              {a.score}/{N}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Checks({ axis }: { axis: Axis }) {
  return (
    <ul className="space-y-2">
      {axis.checks.map((c) => (
        <li key={c.label} className="flex gap-2.5 text-sm">
          <span aria-hidden className={`mt-0.5 w-4 shrink-0 text-center ${c.pass ? 'text-good' : c.pass === null ? 'text-muted' : 'text-bad'}`}>
            {c.pass ? '✓' : c.pass === null ? '–' : '✗'}
          </span>
          <span>
            <span className="text-ink">{c.label}</span>
            <span className="sr-only">{c.pass ? ' (passed)' : c.pass === null ? ' (not enough data)' : ' (not passed)'}</span>
            <span className="block text-xs text-muted">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One axis's checks with a score bar, for its own section of the company page. */
export function Checklist({ axis }: { axis: Axis }) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <div className="flex gap-0.5" aria-hidden>
          {Array.from({ length: N }, (_, i) => (
            <span key={i} className={`w-4 h-1.5 rounded-sm ${i < axis.score ? (axis.score >= 4 ? 'bg-good' : axis.score >= 2 ? 'bg-caution' : 'bg-bad') : 'bg-rule-strong'}`} />
          ))}
        </div>
        <span className="text-xs text-muted num">{axis.score} of {N} checks passed</span>
      </div>
      <Checks axis={axis} />
    </div>
  );
}

export function SnapshotPanel({ insight, assessmentHref }: { insight: Insight; assessmentHref: string }) {
  const [pick, setPick] = useState<Axis['key']>(() => [...insight.axes].sort((a, b) => b.score - a.score)[0].key);
  const axis = insight.axes.find((a) => a.key === pick)!;
  const total = insight.axes.reduce((a, x) => a + x.score, 0);
  return (
    <div className="grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] gap-x-8 gap-y-6">
      <div>
        <Spidergram axes={insight.axes} active={pick} onPick={setPick} />
        <p className="text-center text-xs text-muted mt-1 num">{total} of {5 * N} checks passed</p>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap gap-1.5 mb-4" role="tablist" aria-label="Spidergram axis">
          {insight.axes.map((a) => (
            <button
              key={a.key}
              role="tab"
              aria-selected={pick === a.key}
              onClick={() => setPick(a.key)}
              className={`px-2.5 py-1 rounded text-xs ${pick === a.key ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink border border-rule'}`}
            >
              {a.label} <span className="num text-muted">{a.score}/{N}</span>
            </button>
          ))}
        </div>
        <Checks axis={axis} />
        <p className="text-xs text-muted mt-5">
          Each axis is six simple checks on the latest annual figures, analyst estimates (Nasdaq.com, or TradingView outside the US) and our own fair value; a check we can&apos;t make for lack of data counts as not passed. A rough screen, not a verdict.{' '}
          <Link href={assessmentHref} className="text-link">Assess it properly →</Link>
        </p>
      </div>
    </div>
  );
}

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const pct0 = (n: number) => `${(n * 100).toFixed(0)}%`;
const pct1 = (n: number) => `${(n * 100).toFixed(1)}%`;

export function FairValueBar({ fair, note, assessmentHref }: { fair: FairValue | null; note: string | null; assessmentHref: string }) {
  const [own, setOwn] = useState<ModelInputs | null>(null);
  if (!fair)
    return (
      <div className="text-sm space-y-3">
        <Caveat />
        <p className="text-ink-2">We can&apos;t put a fair value on this one yet.</p>
        <p className="text-muted">{note ?? 'Not enough figures.'}</p>
        <Link href={assessmentHref} className="inline-block text-xs text-link">Open the assessment to fill the gap →</Link>
      </div>
    );
  // With someone's own numbers the bars and headline follow them.
  const inputs = own ?? fair.inputs;
  const fv = own ? modelValue(own) : fair.fairValue;
  const implied = own ? impliedGrowth(own) : fair.implied;
  const gap = fv && fv > 0 ? fair.price / fv - 1 : null;
  const max = Math.max(fair.price, (fv ?? 0) * 1.4, fair.high ?? 0, fair.target ?? 0) * 1.08;
  const at = (v: number) => `${Math.max(0, Math.min((v / max) * 100, 100))}%`;
  const verdict = gap === null ? null : own ? (gap <= -0.2 ? 'undervalued' : gap >= 0.2 ? 'overvalued' : 'about right') : fair.verdict;
  const words =
    gap === null
      ? 'No value with these numbers'
      : verdict === 'nofit'
        ? "Our model doesn't fit this company"
        : verdict === 'disagree'
        ? 'Our model and the market disagree'
        : verdict === 'about right'
          ? `About right: ${pct0(Math.abs(gap))} ${gap < 0 ? 'below' : 'above'} fair value`
          : `${pct0(Math.abs(gap))} ${verdict}`;
  const tone = verdict === 'undervalued' ? 'text-good' : verdict === 'overvalued' ? 'text-bad' : 'text-caution';
  return (
    <div>
      <Caveat />
      <p className={`font-serif text-3xl mt-4 ${tone}`}>{words}</p>
      <p className="text-sm text-ink-2 mt-1">
        {verdict === 'nofit' ? `Our cash flow model gives ${money(fv ?? 0)} against a price of ${money(fair.price)}: too far apart to read as a verdict.` : <>Price {money(fair.price)} against a fair value of {fv && fv > 0 ? money(fv) : 'nothing'}
        {!own && fair.low !== null && fair.high !== null ? ` (range ${money(fair.low)} to ${money(fair.high)})` : ''} from {own ? 'your numbers' : 'our cash flow model'}.</>}
      </p>
      {implied !== null && (
        <p className="text-sm text-ink-2 mt-1">
          <span className="text-muted">What the price assumes:</span> cash flow growing about <b className="text-ink font-medium">{pct0(implied)}</b> in year 1, slowing to {pct0(inputs.terminal)} by year {inputs.years}
          {' '}(we use {pct0(inputs.growth)}).
        </p>
      )}

      {fv !== null && fv > 0 && verdict !== 'nofit' && (
        <>
          <div className="mt-5 relative" aria-hidden>
            <div className="absolute inset-y-0 left-0 flex w-full rounded overflow-hidden">
              <div style={{ width: at(fv * 0.8) }} className="bg-good/15 border-r border-good/40" />
              <div style={{ width: `calc(${at(fv * 1.2)} - ${at(fv * 0.8)})` }} className="bg-caution/10" />
              <div className="flex-1 bg-bad/15 border-l border-bad/40" />
            </div>
            <div className="relative py-3 space-y-3 pr-2">
              <Bar label="Current price" value={fair.price} width={at(fair.price)} colour="var(--series-1)" />
              <div className="relative">
                {!own && fair.low !== null && fair.high !== null && (
                  <div className="absolute inset-y-0 rounded border border-dashed border-accent/70" style={{ left: at(fair.low), width: `calc(${at(fair.high)} - ${at(fair.low)})` }} title="Low to high case" />
                )}
                <Bar label={own ? 'Your fair value' : 'Fair value'} value={fv} width={at(fv)} colour="var(--accent)" />
              </div>
              {fair.target !== null && <Bar label="Analyst target" value={fair.target} width={at(fair.target)} colour="var(--rule-strong)" />}
            </div>
          </div>
          <div className="flex justify-between text-[11px] text-muted mt-1.5">
            <span className="text-good">20% undervalued</span>
            <span>About right</span>
            <span className="text-bad">20% overvalued</span>
          </div>
          {!own && fair.low !== null && <p className="text-[11px] text-muted mt-1">Dashed box: low to high case (slower or faster growth, and a discount rate 1 point higher or lower).</p>}
        </>
      )}

      {!own && fair.notes.length > 0 && (
        <ul className="mt-4 space-y-1.5 text-xs text-ink-2">
          {fair.notes.map((n) => (
            <li key={n} className="flex gap-2">
              <span className="text-caution">!</span>
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}

      <Tweak base={fair.inputs} own={own} setOwn={setOwn} />

      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-link text-xs">How fair value is calculated</summary>
        <p className="text-xs text-muted mt-2 max-w-2xl">
          A two-stage discounted cash flow. It takes the last three years&apos; average cash flow, grows it at the year-1 rate slowing in a straight line to {pct0(fair.inputs.terminal)} by year {fair.inputs.years} (and {pct0(fair.inputs.terminal)} for ever after), discounts each year back to today at the discount rate, adds net cash (or takes off net debt) and divides by the shares. When a company spends far more than depreciation on new buildings and equipment, only upkeep spending is taken off. The discount rate comes from how much the share price swings with the market (its beta).
        </p>
        <dl className="grid sm:grid-cols-2 gap-x-8 mt-3 num">
          {fair.assumptions.map((a) => (
            <div key={a.label} className="flex justify-between gap-3 border-b border-dashed border-rule-strong py-1.5">
              <dt className="text-muted">{a.label}</dt>
              <dd className="text-ink">{a.value}</dd>
            </div>
          ))}
        </dl>
        <Link href={assessmentHref} className="inline-block mt-3 text-xs text-link">Build a full valuation in an assessment →</Link>
      </details>
    </div>
  );
}

function Caveat() {
  return (
    <p className="text-xs text-caution bg-caution-bg rounded px-3 py-2">
      <b className="font-medium">Rough estimate, not a precise value.</b> Small changes to the assumptions move it a lot, and it can be well off, especially for fast-growing companies. Use it as a sense check alongside everything else.
    </p>
  );
}

/** "Try your own numbers": sliders that rerun the model in the browser. Nothing is saved. */
function Tweak({ base, own, setOwn }: { base: ModelInputs; own: ModelInputs | null; setOwn: (m: ModelInputs | null) => void }) {
  const [open, setOpen] = useState(false);
  const cur = own ?? base;
  const set = (patch: Partial<ModelInputs>) => setOwn({ ...cur, ...patch });
  return (
    <div className="mt-4 rounded border border-rule">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs">
        <span className="text-link">{open ? '▾' : '▸'} Try your own numbers</span>
        {own && <span className="text-muted">· showing your numbers</span>}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-3 text-xs">
          <Slider label="Growth in year 1" value={cur.growth} min={-0.1} max={0.5} step={0.005} fmt={pct1} onChange={(v) => set({ growth: v })} />
          <Slider label={`Growth by year ${cur.years} and after`} value={cur.terminal} min={0} max={0.05} step={0.0025} fmt={pct1} onChange={(v) => set({ terminal: v })} />
          <Slider label="Discount rate" value={cur.discount} min={0.05} max={0.15} step={0.0025} fmt={pct1} onChange={(v) => set({ discount: Math.max(v, cur.terminal + 0.005) })} />
          {base.ownerBase !== null && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-muted w-40 shrink-0">Starting cash flow</span>
              {(
                [
                  ['owner', `Upkeep spending only (${bigMoney(base.ownerBase)})`],
                  ['fcf', `All spending (${bigMoney(base.fcfBase)})`],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input type="radio" checked={cur.basis === k} onChange={() => set({ basis: k })} className="accent-[var(--accent)]" /> {l}
                </label>
              ))}
            </div>
          )}
          <div className="flex items-center gap-3 pt-1">
            <button onClick={() => setOwn(null)} disabled={!own} className="text-link disabled:opacity-40">Reset to our numbers</button>
            <span className="text-muted">Just for you, nothing is saved.</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt: (n: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3">
      <span className="text-muted w-40 shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="flex-1 accent-[var(--accent)]" />
      <span className="w-14 text-right num text-ink">{fmt(value)}</span>
    </label>
  );
}

const bigMoney = (n: number) => `$${Math.abs(n) >= 1e9 ? `${(n / 1e9).toFixed(1)}bn` : `${(n / 1e6).toFixed(0)}m`}`;

function Bar({ label, value, width, colour }: { label: string; value: number; width: string; colour: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-9 rounded-r flex items-center px-3 min-w-[9rem]" style={{ width, background: colour }}>
        <span className="text-xs font-medium text-white whitespace-nowrap drop-shadow-sm">
          {label} <span className="num">{money(value)}</span>
        </span>
      </div>
    </div>
  );
}
