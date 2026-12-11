'use client';

// The period picker every chart over time shares: preset buttons plus "Custom" with two dates.
// The choice goes into the page link (?range=1y or ?range=2026-01-01_2026-06-30), so a link
// sent to someone opens on the same window.

import { useCallback, useState } from 'react';
import { useUrlParam } from './useUrlParam';
import { day } from './bits';

export interface Preset {
  id: string;
  label: string;
  /** First day of the window; null means the start of the data. */
  from: string | null;
  disabled?: boolean;
}

export type Picked = { id: string } | { from: string; to: string };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const PARAM = 'range';

export function parseRange(raw: string | null): Picked | null {
  if (!raw) return null;
  const [a, b] = raw.split('_');
  if (b !== undefined) return ISO.test(a) && ISO.test(b) && a < b ? { from: a, to: b } : null;
  return /^[a-z0-9-]{1,20}$/i.test(raw) ? { id: raw.toLowerCase() } : null;
}

const toParam = (p: Picked) => ('id' in p ? p.id : `${p.from}_${p.to}`);

/** The chosen period, read from and written to the page link. The server renders the default. */
export function useRange(defaultId: string, param = PARAM): [Picked, (p: Picked) => void] {
  const [raw, setRaw] = useUrlParam(param, defaultId);
  const picked = parseRange(raw) ?? { id: defaultId };
  const set = useCallback((p: Picked) => setRaw(toParam(p)), [setRaw]);
  return [picked, set];
}

export interface Span {
  from: string;
  to: string;
  /** Words for "over …", e.g. "1 month" or "3 Feb 2025 to 9 Nov 2026". */
  label: string;
  custom: boolean;
  /** Set when the custom start is before the data begins. */
  clippedFrom: string | null;
}

/** Turn a pick into dates, kept inside the data we have. An unknown or disabled preset falls back to the first usable one. */
export function resolveRange(picked: Picked, presets: Preset[], min: string, max: string, fallbackId: string): Span {
  if ('from' in picked) {
    const to = picked.to > max || picked.to < min ? max : picked.to;
    const from = picked.from < min ? min : picked.from >= to ? min : picked.from;
    return { from, to, label: `${day(from, { year: true })} to ${day(to, { year: true })}`, custom: true, clippedFrom: picked.from < min ? min : null };
  }
  const p = presets.find((x) => x.id === picked.id && !x.disabled) ?? presets.find((x) => x.id === fallbackId) ?? presets[0];
  return { from: p.from ?? min, to: max, label: p.label, custom: false, clippedFrom: null };
}

export function RangeBar({
  presets,
  picked,
  onPick,
  min,
  max,
  look = 'pill',
  className = '',
}: {
  presets: Preset[];
  picked: Picked;
  onPick: (p: Picked) => void;
  min: string;
  max: string;
  look?: 'pill' | 'compact';
  className?: string;
}) {
  const custom = 'from' in picked;
  const btn = (on: boolean) =>
    look === 'pill'
      ? `px-3 py-1 rounded-full text-xs border disabled:opacity-30 disabled:cursor-not-allowed ${on ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`
      : `px-2 py-0.5 rounded text-xs disabled:opacity-30 disabled:cursor-not-allowed ${on ? 'bg-ink text-paper font-medium' : 'text-ink-2 hover:text-ink'}`;

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Period">
        {presets.map((p) => (
          <button key={p.id} role="tab" aria-selected={!custom && picked.id === p.id} disabled={p.disabled} onClick={() => onPick({ id: p.id })} className={btn(!custom && picked.id === p.id)}>
            {p.label}
          </button>
        ))}
        <button role="tab" aria-selected={custom} onClick={() => !custom && onPick({ from: defaultFrom(max, min), to: max })} className={btn(custom)}>
          Custom
        </button>
      </div>
      {custom && <CustomDates key={toParam(picked)} picked={picked} onPick={onPick} min={min} max={max} />}
    </div>
  );
}

function CustomDates({ picked, onPick, min, max }: { picked: { from: string; to: string }; onPick: (p: Picked) => void; min: string; max: string }) {
  // Draft dates so a half-typed date doesn't redraw the chart.
  const [from, setFrom] = useState(picked.from);
  const [to, setTo] = useState(picked.to);
  const commit = (f: string, t: string) => {
    if (ISO.test(f) && ISO.test(t) && f < t) onPick({ from: f, to: t });
  };
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted ml-1">
      <input
        type="date"
        aria-label="Start date"
        value={from}
        min={min}
        max={max}
        onChange={(e) => {
          setFrom(e.target.value);
          commit(e.target.value, to);
        }}
        className="field-input px-1.5 py-0.5 text-xs num"
      />
      <span>to</span>
      <input
        type="date"
        aria-label="End date"
        value={to}
        min={min}
        max={max}
        onChange={(e) => {
          setTo(e.target.value);
          commit(from, e.target.value);
        }}
        className="field-input px-1.5 py-0.5 text-xs num"
      />
      {ISO.test(from) && ISO.test(to) && from >= to && <span className="text-bad">Start must be before end</span>}
    </div>
  );
}

/** Where "Custom" starts if nothing was picked before: three months back, or the start of the data. */
function defaultFrom(max: string, min: string) {
  const d = new Date(`${max}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 3);
  const iso = d.toISOString().slice(0, 10);
  return iso < min ? min : iso;
}

export function ClipNote({ w }: { w: Span }) {
  return w.clippedFrom ? <p className="text-xs text-muted mt-1">Our data starts on {day(w.clippedFrom, { year: true })}, so the chart shows from then.</p> : null;
}
