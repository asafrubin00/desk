'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DataFlag, Fig } from '@/lib/dataset';
import type { Maybe } from '@/lib/calc/analysis';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

/** A compact link to the filing a reported figure came from. */
export function Src({ fig, label }: { fig: Fig | null | undefined; label?: string }) {
  if (!fig) return null;
  const s = fig.src;
  const title = [
    `${s.tag}`,
    s.start ? `Period ${s.start} to ${s.end}` : `As at ${s.end}`,
    `${s.form} filed ${s.filed}`,
    `Accession ${s.accn}`,
    fig.derivation ?? '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <a href={s.url} target="_blank" rel="noreferrer" className="src text-[11px] whitespace-nowrap" title={title}>
      {label ?? `${s.form} ${s.filed.slice(0, 7)}`}
      {fig.derivation ? '*' : ''}
    </a>
  );
}

export function Unavailable({ reason, inline }: { reason: string; inline?: boolean }) {
  return inline ? (
    <span className="text-muted italic" title={reason}>
      unavailable
    </span>
  ) : (
    <p className="text-sm text-muted italic">Unavailable - {reason}</p>
  );
}

export function Calc<T>({ m, render, inline = true }: { m: Maybe<T>; render: (v: T) => ReactNode; inline?: boolean }) {
  if (!m.ok) return <Unavailable reason={m.reason} inline={inline} />;
  return <span className="calc">{render(m.value)}</span>;
}

export function SectionTitle({ n, children, sub, id }: { n?: number | string; children: ReactNode; sub?: ReactNode; id?: string }) {
  return (
    <header id={id} className="mb-4 scroll-mt-24">
      <h2 className="font-serif text-2xl leading-tight text-ink">
        {n !== undefined && <span className="text-accent mr-2">{n}.</span>}
        {children}
      </h2>
      {sub && <p className="text-sm text-muted mt-1 max-w-3xl">{sub}</p>}
    </header>
  );
}

export function Card({ children, className, title, aside }: { children: ReactNode; className?: string; title?: ReactNode; aside?: ReactNode }) {
  return (
    <section className={cx('bg-card border border-rule rounded-md p-4 sm:p-5', className)}>
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-3 mb-3">
          {title && <h3 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">{title}</h3>}
          {aside && <div className="text-xs text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Legend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
      <span>
        <span className="text-ink font-medium">1,234</span> <a className="src">10-K</a> reported, with source
      </span>
      <span>
        <span className="calc font-medium">1,234</span> calculated by our code
      </span>
      <span>
        <span className="field-input px-1.5 text-ink">input</span> our assumption or words
      </span>
      <span>
        <span className="ai-block px-1.5 text-ai">AI draft</span> unverified until accepted
      </span>
    </div>
  );
}

const SEV: Record<DataFlag['severity'], string> = {
  material: 'bg-material-bg border-bad/40 text-ink',
  caution: 'bg-caution-bg border-caution/40 text-ink',
  info: 'bg-card border-rule text-ink-2',
};

export function Flags({ flags, filter }: { flags: DataFlag[]; filter?: DataFlag['severity'][] }) {
  const list = filter ? flags.filter((f) => filter.includes(f.severity)) : flags;
  if (!list.length) return null;
  return (
    <ul className="space-y-1.5">
      {list.map((f) => (
        <li key={f.code} className={cx('text-sm border rounded px-3 py-2 leading-snug', SEV[f.severity])}>
          <span className={cx('text-[10px] uppercase tracking-wider font-semibold mr-2', f.severity === 'material' ? 'text-bad' : f.severity === 'caution' ? 'text-caution' : 'text-muted')}>
            {f.severity}
          </span>
          {f.message}
          {f.sourceUrl && (
            <>
              {' '}
              <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="src text-xs">
                filing ↗
              </a>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Numeric input for an assumption. Displays and accepts percentages when pct is set. */
export function NumInput({
  value,
  onChange,
  pct,
  step,
  min,
  max,
  suffix,
  width = 'w-24',
  placeholder,
  ariaLabel,
  disabled,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  pct?: boolean;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  width?: string;
  placeholder?: string;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const toText = (v: number | null) => (v === null ? '' : pct ? String(+(v * 100).toFixed(4)) : String(v));
  const [text, setText] = useState(toText(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(toText(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="number"
        inputMode="decimal"
        aria-label={ariaLabel}
        className={cx('field-input num px-2 py-1 text-sm text-right', width)}
        value={text}
        step={step ?? (pct ? 0.5 : 1)}
        min={min}
        max={max}
        placeholder={placeholder}
        disabled={disabled}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setText(toText(value));
        }}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim() === '') return onChange(null);
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(pct ? n / 100 : n);
        }}
      />
      {(suffix ?? (pct ? '%' : '')) && <span className="text-xs text-muted">{suffix ?? '%'}</span>}
    </span>
  );
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-sm cursor-pointer py-1">
      <input type="checkbox" className="mt-1 accent-[var(--accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="text-ink">{label}</span>
        {hint && <span className="block text-xs text-muted mt-0.5">{hint}</span>}
      </span>
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, ariaLabel }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex flex-wrap rounded border border-input-rule overflow-hidden">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('px-3 py-1.5 text-sm border-r border-input-rule last:border-r-0', value === o.value ? 'bg-accent text-paper font-medium' : 'bg-input-bg text-ink-2 hover:bg-accent-soft/50')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Reviewed({ checked, onChange, what }: { checked: boolean; onChange: (v: boolean) => void; what: string }) {
  return (
    <label className={cx('inline-flex items-center gap-2 text-xs px-2.5 py-1 rounded border cursor-pointer', checked ? 'border-good/50 text-good' : 'border-caution/50 text-caution bg-caution-bg')}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--good)]" />
      {checked ? `${what} reviewed` : `${what}: defaults not yet reviewed`}
    </label>
  );
}
