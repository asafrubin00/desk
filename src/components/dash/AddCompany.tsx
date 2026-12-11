'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import type { SymbolMatch } from '@/lib/server/symbols';

type Option = SymbolMatch & { ours?: boolean };

/** Type a name or ticker, pick from the list. Companies already on our list come first. */
export function AddCompany({
  onAdd,
  busy,
  compact = false,
  placeholder,
  ours = [],
  exclude = [],
}: {
  onAdd: (m: SymbolMatch) => void;
  busy: boolean;
  compact?: boolean;
  placeholder?: string;
  /** Our companies; matches among them are listed first. */
  ours?: { ticker: string; name: string; exchange?: string }[];
  /** Tickers to leave out (e.g. already on this watchlist). */
  exclude?: string[];
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SymbolMatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [hi, setHi] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await fetch(`/api/companies/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        const j = await r.json();
        setResults(j.results ?? []);
        setHi(0);
        setOpen(true);
      } catch {
        /* superseded or offline */
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function pick(m: SymbolMatch) {
    onAdd(m);
    setQ('');
    setResults([]);
    setOpen(false);
  }

  const term = q.trim().toLowerCase();
  const words = term.split(/\s+/).filter(Boolean);
  const local: Option[] =
    term.length >= 1
      ? ours
          .filter((o) => !exclude.includes(o.ticker) && (o.ticker.toLowerCase().startsWith(term) || words.every((w) => o.name.toLowerCase().includes(w))))
          .slice(0, 6)
          .map((o) => ({ ticker: o.ticker, name: o.name, exchange: o.exchange ?? '', ours: true }))
      : [];
  const ourKeys = new Set(ours.map((o) => o.ticker));
  const remote: Option[] = term.length >= 2 ? results.filter((r) => !ourKeys.has(r.ticker) && !exclude.includes(r.ticker)) : [];
  const shown: Option[] = [...local, ...remote];
  return (
    <div className={compact ? '' : 'bg-card border border-rule rounded-lg p-4'} ref={box}>
      <label className={compact ? 'sr-only' : 'text-xs text-muted block mb-1.5'} htmlFor="add-company">Add a company, or look one up</label>
      <div className="relative">
        <input
          id="add-company"
          className="field-input px-2.5 py-1.5 text-sm w-full"
          placeholder={placeholder ?? (compact ? "+ Add a company, or look one up" : "Company name or ticker")}
          autoComplete="off"
          value={q}
          disabled={busy}
          onChange={(e) => {
            setQ(e.target.value);
            setHi(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (!open || !shown.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, shown.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); pick(shown[hi]); }
            if (e.key === 'Escape') setOpen(false);
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls="add-company-list"
        />
        {open && term.length >= 1 && (shown.length > 0 || term.length >= 2) && (
          <ul id="add-company-list" role="listbox" className="absolute z-20 left-0 right-0 mt-1 max-h-80 overflow-auto rounded-md border border-rule bg-card shadow-lg text-sm">
            {loading && !shown.length && <li className="px-3 py-2 text-muted">Searching…</li>}
            {loading && local.length > 0 && !remote.length && <li className="px-3 py-2 text-xs text-muted border-t border-rule">Searching elsewhere…</li>}
            {!loading && !shown.length && <li className="px-3 py-2 text-muted">No matches.</li>}
            {shown.map((m, i) => (
              <Fragment key={m.ticker}>
              {i === 0 && m.ours && <li className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted">In our list</li>}
              {!m.ours && (i === 0 || shown[i - 1].ours) && <li className="px-3 pt-2 pb-1 text-[11px] uppercase tracking-wide text-muted border-t border-rule">{loading ? 'Searching elsewhere…' : 'Elsewhere'}</li>}
              <li role="option" aria-selected={i === hi} className={`flex items-center ${i === hi ? 'bg-paper' : ''}`} onMouseEnter={() => setHi(i)}>
                <button type="button" onClick={() => pick(m)} className="flex-1 min-w-0 text-left px-3 py-2" title="Add to Companies">
                  <span className="text-ink">{m.name}</span>
                  <span className="block text-xs text-muted">
                    {m.ticker}{m.exchange ? ` · ${m.exchange}` : ''}
                  </span>
                </button>
                <a href={`/companies/${encodeURIComponent(m.ticker)}`} className="px-3 py-2 text-xs text-link whitespace-nowrap" title="Open its page without adding it">
                  View page
                </a>
              </li>
              </Fragment>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
