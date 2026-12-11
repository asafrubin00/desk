'use client';

// Sorting and filtering for watchlist tables: a menu on every column header, a tag filter at the
// top, and the tag picker inside each row.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CompanyRow } from '@/lib/server/companies';
import { UNIT, type Column } from './columns';

export type Filter = { values?: string[]; min?: number | null; max?: number | null };
export type Filters = Record<string, Filter>;
export type Sort = { id: string; dir: 1 | -1 } | undefined;

export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return { open, setOpen, ref };
}

export const tagStyle = (color: number) => ({
  background: `color-mix(in oklab, var(--series-${color}) 22%, var(--card))`,
  borderColor: `color-mix(in oklab, var(--series-${color}) 55%, var(--card))`,
});

export function TagChip({ name, color, onRemove }: { name: string; color: number; onRemove?: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border px-1.5 text-[11px] leading-[18px] text-ink whitespace-nowrap" style={tagStyle(color)}>
      {name}
      {onRemove && (
        <button onClick={onRemove} className="text-muted hover:text-ink" aria-label={`Remove ${name}`}>
          ×
        </button>
      )}
    </span>
  );
}

/** Does a row pass every active filter? `valuesOf` lets the view supply values a column can't know (tags). */
export function passes(r: CompanyRow, filters: Filters, cols: Map<string, Column>, valuesOf: (id: string, r: CompanyRow) => string[] | null) {
  for (const [id, f] of Object.entries(filters)) {
    const c = cols.get(id);
    const own = valuesOf(id, r);
    if (f.values?.length) {
      const v = own ?? (c?.filter?.kind === 'values' ? c.filter.get(r) : []);
      if (!v.some((x) => f.values!.includes(x))) return false;
    }
    if ((f.min ?? null) !== null || (f.max ?? null) !== null) {
      if (c?.filter?.kind !== 'range') continue;
      const v = c.filter.get(r);
      if (v === null) return false;
      if (f.min !== null && f.min !== undefined && v < f.min) return false;
      if (f.max !== null && f.max !== undefined && v > f.max) return false;
    }
  }
  return true;
}

export const isActive = (f: Filter | undefined) => !!f && (!!f.values?.length || (f.min ?? null) !== null || (f.max ?? null) !== null);

/** Header with a menu: sort either way, and filter by values or a range. */
export function HeaderMenu({
  col,
  label,
  sort,
  onSort,
  filter,
  onFilter,
  options,
  align,
}: {
  col: Column;
  label: ReactNode;
  sort: Sort;
  onSort: (s: Sort) => void;
  filter: Filter | undefined;
  onFilter: (f: Filter | undefined) => void;
  /** Values to choose from, with counts, for value filters. */
  options: { value: string; count: number }[];
  align?: 'right';
}) {
  const { open, setOpen, ref } = usePopover();
  const on = sort?.id === col.id;
  const active = isActive(filter);
  const kind = col.filter?.kind;
  const unit = col.filter?.kind === 'range' ? UNIT[col.filter.unit] : null;
  const [q, setQ] = useState('');
  const shownOpts = options.filter((o) => o.value.toLowerCase().includes(q.toLowerCase()));
  const toInput = (n: number | null | undefined) => (n === null || n === undefined || !unit ? '' : String(Math.round((n / unit.k) * 100) / 100));
  const fromInput = (v: string) => (v.trim() === '' || !unit ? null : Number.isFinite(Number(v)) ? Number(v) * unit.k : null);

  return (
    <div className={`relative inline-block ${align === 'right' ? 'text-right' : ''}`} ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={`inline-flex items-center gap-1 hover:text-ink ${on || active ? 'text-ink' : ''}`} title={col.hint} aria-haspopup="dialog" aria-expanded={open}>
        {label}
        {on && <span aria-label={sort!.dir === -1 ? 'sorted high to low' : 'sorted low to high'}>{sort!.dir === -1 ? '↓' : '↑'}</span>}
        {active && <span className="w-1.5 h-1.5 rounded-full bg-accent" aria-label="filtered" />}
      </button>
      {open && (
        <div role="dialog" aria-label={`Sort and filter ${col.label}`} className={`absolute z-40 top-6 ${align === 'right' ? 'right-0' : 'left-0'} w-64 rounded-lg border border-rule-strong bg-card shadow-2xl p-3 text-left text-sm font-normal normal-case tracking-normal text-ink`}>
          {col.hint && <p className="text-xs text-muted mb-2">{col.hint}</p>}
          {col.sort && (
            <div className="flex gap-1 mb-3">
              {([[-1, kind === 'values' ? 'Z → A' : 'High → low'], [1, kind === 'values' ? 'A → Z' : 'Low → high']] as const).map(([d, l]) => (
                <button key={d} onClick={() => onSort(on && sort!.dir === d ? undefined : { id: col.id, dir: d })} className={`flex-1 px-2 py-1 rounded border text-xs ${on && sort!.dir === d ? 'bg-ink text-paper border-ink' : 'border-rule hover:bg-paper'}`}>
                  {l}
                </button>
              ))}
            </div>
          )}
          {kind === 'values' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-muted">Show only</span>
                {active && (
                  <button className="text-xs text-link" onClick={() => onFilter(undefined)}>
                    Clear
                  </button>
                )}
              </div>
              {options.length > 8 && <input className="field-input w-full px-2 py-1 text-xs mb-1.5" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />}
              <div className="max-h-56 overflow-y-auto space-y-0.5">
                {shownOpts.map((o) => {
                  const checked = filter?.values?.includes(o.value) ?? false;
                  return (
                    <label key={o.value} className="flex items-center gap-2 px-1 py-0.5 rounded hover:bg-paper">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const cur = filter?.values ?? [];
                          const next = checked ? cur.filter((x) => x !== o.value) : [...cur, o.value];
                          onFilter(next.length ? { ...filter, values: next } : undefined);
                        }}
                      />
                      <span className="flex-1 truncate">{o.value}</span>
                      <span className="text-xs text-muted num">{o.count}</span>
                    </label>
                  );
                })}
                {!shownOpts.length && <p className="text-xs text-muted">Nothing to filter on.</p>}
              </div>
            </div>
          )}
          {kind === 'range' && unit && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-muted">Between{unit.label ? ` (${unit.label})` : ''}</span>
                {active && (
                  <button className="text-xs text-link" onClick={() => onFilter(undefined)}>
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input className="field-input w-full px-2 py-1 text-xs num" inputMode="decimal" placeholder="min" defaultValue={toInput(filter?.min)} onChange={(e) => onFilter(clean({ ...filter, min: fromInput(e.target.value) }))} aria-label="Minimum" />
                <span className="text-muted text-xs">to</span>
                <input className="field-input w-full px-2 py-1 text-xs num" inputMode="decimal" placeholder="max" defaultValue={toInput(filter?.max)} onChange={(e) => onFilter(clean({ ...filter, max: fromInput(e.target.value) }))} aria-label="Maximum" />
              </div>
              <p className="text-[11px] text-muted mt-1">Rows with no figure are hidden while this is on.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const clean = (f: Filter): Filter | undefined => (isActive(f) ? f : undefined);

/** The tags on one row, and a picker to change them or make new ones. */
export function TagCell({ tags, defs, onChange, canEdit = true }: { tags: string[]; defs: { name: string; color: number }[]; onChange: (tags: string[]) => void; canEdit?: boolean }) {
  const { open, setOpen, ref } = usePopover();
  const [name, setName] = useState('');
  const colorOf = (n: string) => defs.find((d) => d.name === n)?.color ?? 1;
  const toggle = (n: string) => onChange(tags.includes(n) ? tags.filter((t) => t !== n) : [...tags, n]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => canEdit && setOpen((o) => !o)} className="flex items-center gap-1 min-h-[20px] max-w-[24ch] overflow-hidden text-left group/tags" aria-label={tags.length ? `Tags: ${tags.join(', ')}. Change` : 'Add a tag'}>
        {tags.map((t) => (
          <TagChip key={t} name={t} color={colorOf(t)} />
        ))}
        {!tags.length && <span className="text-xs text-muted opacity-0 group-hover/row:opacity-60 group-hover/tags:opacity-100">+ tag</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Tags" className="absolute z-40 top-6 left-0 w-56 rounded-lg border border-rule-strong bg-card shadow-2xl p-2 text-sm">
          <div className="max-h-56 overflow-y-auto">
            {defs.map((d) => (
              <label key={d.name} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-paper">
                <input type="checkbox" checked={tags.includes(d.name)} onChange={() => toggle(d.name)} />
                <TagChip name={d.name} color={d.color} />
              </label>
            ))}
            {!defs.length && <p className="text-xs text-muted px-1.5 py-1">No tags on this list yet. Make one:</p>}
          </div>
          <form
            className="flex gap-1.5 mt-1.5 pt-1.5 border-t border-rule"
            onSubmit={(e) => {
              e.preventDefault();
              const n = name.trim().slice(0, 30);
              if (!n) return;
              if (!tags.includes(n)) onChange([...tags, n]);
              setName('');
            }}
          >
            <input autoFocus className="field-input flex-1 min-w-0 px-2 py-1 text-xs" placeholder="New tag, e.g. Very interesting" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
            <button type="submit" disabled={!name.trim()} className="px-2 py-1 rounded bg-ink text-paper text-xs disabled:opacity-40">
              Add
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** The "Tags" filter at the top of a list, with tag management (rename, colour, delete). */
export function TagFilter({
  defs,
  counts,
  selected,
  onSelect,
  onRename,
  onColor,
  onDelete,
  onCreate,
}: {
  defs: { name: string; color: number }[];
  counts: Record<string, number>;
  selected: string[];
  onSelect: (names: string[]) => void;
  onRename: (from: string, to: string) => void;
  onColor: (name: string, color: number) => void;
  onDelete: (name: string) => void;
  onCreate: (name: string) => void;
}) {
  const { open, setOpen, ref } = usePopover();
  const [manage, setManage] = useState(false);
  const [name, setName] = useState('');
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${selected.length ? 'border-accent text-ink' : 'border-rule text-ink-2 hover:text-ink'}`} aria-haspopup="dialog" aria-expanded={open}>
        Tags{selected.length ? `: ${selected.length === 1 ? selected[0] : `${selected.length} selected`}` : ''} <span className="text-muted">▾</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Filter by tag" className="absolute z-40 top-8 left-0 w-72 rounded-lg border border-rule-strong bg-card shadow-2xl p-3 text-sm">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs text-muted">{manage ? 'Manage tags' : 'Show companies with any of'}</span>
            <span className="flex gap-3 text-xs">
              {!manage && selected.length > 0 && (
                <button className="text-link" onClick={() => onSelect([])}>
                  Clear
                </button>
              )}
              <button className="text-link" onClick={() => setManage((m) => !m)}>
                {manage ? 'Done' : 'Manage'}
              </button>
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-0.5">
            {defs.map((d) =>
              manage ? (
                <div key={d.name} className="flex items-center gap-1.5 px-1 py-0.5">
                  <button onClick={() => onColor(d.name, (d.color % 8) + 1)} className="w-4 h-4 rounded-full border shrink-0" style={tagStyle(d.color)} title="Change colour" aria-label={`Change colour of ${d.name}`} />
                  <input
                    className="field-input flex-1 min-w-0 px-1.5 py-0.5 text-xs"
                    defaultValue={d.name}
                    maxLength={30}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v && v !== d.name) onRename(d.name, v);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                    aria-label={`Rename ${d.name}`}
                  />
                  <button onClick={() => onDelete(d.name)} className="text-xs text-muted hover:text-bad px-1" aria-label={`Delete ${d.name}`}>
                    Delete
                  </button>
                </div>
              ) : (
                <label key={d.name} className="flex items-center gap-2 px-1 py-0.5 rounded hover:bg-paper">
                  <input type="checkbox" checked={selected.includes(d.name)} onChange={() => onSelect(selected.includes(d.name) ? selected.filter((x) => x !== d.name) : [...selected, d.name])} />
                  <TagChip name={d.name} color={d.color} />
                  <span className="ml-auto text-xs text-muted num">{counts[d.name] ?? 0}</span>
                </label>
              ),
            )}
            {!defs.length && <p className="text-xs text-muted">No tags yet. Make one below, or click “+ tag” on any row.</p>}
          </div>
          <form
            className="flex gap-1.5 mt-2 pt-2 border-t border-rule"
            onSubmit={(e) => {
              e.preventDefault();
              const n = name.trim().slice(0, 30);
              if (n) onCreate(n);
              setName('');
            }}
          >
            <input className="field-input flex-1 min-w-0 px-2 py-1 text-xs" placeholder="New tag" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} aria-label="New tag name" />
            <button type="submit" disabled={!name.trim()} className="px-2 py-1 rounded bg-ink text-paper text-xs disabled:opacity-40">
              Add
            </button>
          </form>
          <p className="text-[11px] text-muted mt-2">Tags belong to this list, and anyone who opens the list sees them.</p>
        </div>
      )}
    </div>
  );
}
