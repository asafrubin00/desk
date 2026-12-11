'use client';

// One search box for the Companies page: typing filters the table, and companies not in
// the table appear underneath with "View page" and "Add".

import { useEffect, useRef, useState } from 'react';
import type { SymbolMatch } from '@/lib/server/symbols';
import { confirmDialog } from '@/components/ui/Overlay';

/** "Space Exploration Technologies Corp." and "SPACE EXPLORATION TECHNOLOGIES" are the same company. */
export const nameKey = (n: string) =>
  n
    .toLowerCase()
    .replace(/[.,'’&]/g, ' ')
    .replace(/\b(inc|corp|corporation|co|ltd|limited|plc|ag|sa|nv|se|spa|s p a|group|holdings?|the|class [a-z]|ordinary shares?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function CompanySearch({
  value,
  onChange,
  known,
  onAdd,
  busy,
  ours,
  hidden,
  onClearFilters,
}: {
  value: string;
  onChange: (v: string) => void;
  known: Set<string>;
  onAdd: (m: SymbolMatch) => void;
  busy: boolean;
  /** Our companies, to spot another listing of one we already have. */
  ours: { ticker: string; name: string }[];
  /** Our companies that match the search but are hidden by the filters. */
  hidden: { ticker: string; name: string }[];
  onClearFilters: () => void;
}) {
  const [results, setResults] = useState<SymbolMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = value.trim();
    if (term.length < 2) {
      setResults([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/companies/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        const j = await r.json();
        setResults(j.results ?? []);
      } catch {
        /* superseded or offline */
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [value]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const others = results.filter((m) => !known.has(m.ticker.toUpperCase()));
  const twinOf = (m: SymbolMatch) => ours.find((o) => nameKey(o.name) && nameKey(o.name) === nameKey(m.name));
  const show = open && value.trim().length >= 2 && (loading || others.length > 0 || hidden.length > 0);

  async function add(m: SymbolMatch) {
    const twin = twinOf(m);
    if (twin) {
      const yes = await confirmDialog({
        title: `We already have ${twin.name} (${twin.ticker})`,
        body: <p>{m.ticker} on {m.exchange} is another listing of the same company. Add it as well?</p>,
        confirm: 'Add anyway',
        cancel: 'No, keep one',
      });
      if (!yes) return;
    }
    onAdd(m);
    setOpen(false);
  }

  return (
    <div ref={box} className="relative w-full sm:w-80">
      <input
        className="field-input px-3 py-1.5 text-sm w-full"
        placeholder="Search, or find a company to add"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
        aria-label="Search companies"
        autoComplete="off"
      />
      {show && (
        <div className="absolute z-30 left-0 right-0 sm:right-auto sm:w-[26rem] mt-1 rounded-md border border-rule-strong bg-card shadow-xl text-sm">
          {hidden.length > 0 && (
            <div className="px-3 py-2 border-b border-rule">
              <p className="text-[11px] uppercase tracking-wide text-muted mb-1">In our list, hidden by your filters</p>
              {hidden.slice(0, 3).map((h) => (
                <p key={h.ticker} className="text-ink">
                  {h.name} <span className="text-xs text-muted">{h.ticker}</span>
                </p>
              ))}
              <button type="button" onClick={onClearFilters} className="mt-1 text-xs text-link">Clear filters to show {hidden.length === 1 ? 'it' : 'them'}</button>
            </div>
          )}
          {(loading || others.length > 0) && <p className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted">Not in our list</p>}
          {loading && !others.length && <p className="px-3 py-2 text-muted">Searching…</p>}
          <ul className="max-h-80 overflow-auto">
            {others.map((m) => (
              <li key={m.ticker} className="flex items-center gap-2 px-3 py-1.5 hover:bg-paper">
                <span className="flex-1 min-w-0">
                  <span className="text-ink truncate block">{m.name}</span>
                  <span className="text-xs text-muted">
                    {m.ticker} · {m.exchange}
                    {twinOf(m) && <span className="text-caution"> · another listing of {twinOf(m)!.ticker}, which we have</span>}
                  </span>
                </span>
                <a href={`/companies/${encodeURIComponent(m.ticker)}`} className="text-xs text-link whitespace-nowrap">
                  View page
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void add(m)}
                  className="text-xs px-2 py-0.5 rounded border border-rule-strong text-ink hover:border-accent disabled:opacity-50 whitespace-nowrap"
                >
                  + Add
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
