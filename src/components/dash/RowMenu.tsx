'use client';

// Everything you can do to one company, in one menu: right-click a row, or press its ⋯ button.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CompanyRow, Watchlist } from '@/lib/server/companies';

export interface RowMenuActions {
  open: () => void;
  openNewTab: () => void;
  toggleList: (w: Watchlist, on: boolean) => void;
  newList: (name: string) => void;
  compare: () => void;
  notes: () => void;
  copy: () => void;
  copyLink: () => void;
  merge: () => void;
  remove: () => void;
  /** Inside a watchlist: take it off just that list. */
  removeFromList?: { name: string; run: () => void };
}

export function RowMenu({ row, watchlists, at, actions, onClose }: { row: CompanyRow; watchlists: Watchlist[]; at: { x: number; y: number }; actions: RowMenuActions; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  const [lists, setLists] = useState(false);
  const [name, setName] = useState('');

  // Keep the menu on screen.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at, lists]);

  useEffect(() => {
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const scroll = () => onClose();
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('resize', scroll);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
      window.removeEventListener('resize', scroll);
    };
  }, [onClose]);

  const run = (f: () => void) => () => {
    f();
    onClose();
  };
  const onLists = watchlists.filter((w) => w.tickers.includes(row.ticker)).length;

  return (
    <div
      ref={box}
      role="menu"
      aria-label={`Actions for ${row.name}`}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-50 w-64 rounded-lg border border-rule-strong bg-card shadow-2xl py-1.5 text-sm"
      onContextMenu={(e) => e.preventDefault()}
    >
      <p className="px-3 pt-1 pb-2 text-xs text-muted truncate border-b border-rule mb-1">
        <span className="text-ink font-medium">{row.name}</span> · {row.ticker}
      </p>
      <Item onClick={run(actions.open)}>Open company page</Item>
      <Item onClick={run(actions.openNewTab)}>Open in a new tab</Item>
      <Item onClick={() => setLists((v) => !v)} aria-expanded={lists}>
        <span className="flex-1">Watchlists{onLists ? <span className="text-muted"> · on {onLists}</span> : null}</span>
        <span className="text-muted text-xs">{lists ? '▾' : '▸'}</span>
      </Item>
      {lists && (
        <div className="mx-2 mb-1 rounded border border-rule bg-paper py-1">
          {watchlists.map((w) => {
            const has = w.tickers.includes(row.ticker);
            return (
              <button key={w.id} role="menuitemcheckbox" aria-checked={has} onClick={() => actions.toggleList(w, !has)} className="w-full flex items-center gap-2 px-2.5 py-1 text-left hover:bg-card">
                <span className={`w-4 text-center ${has ? 'text-accent' : 'text-transparent'}`}>✓</span>
                <span className="flex-1 truncate text-ink-2">{w.name}</span>
              </button>
            );
          })}
          <form
            className="flex gap-1.5 px-2 pt-1.5 mt-1 border-t border-rule"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              actions.newList(name.trim());
              setName('');
            }}
          >
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="New watchlist" className="field-input flex-1 min-w-0 px-2 py-1 text-xs" aria-label="New watchlist name" />
            <button type="submit" disabled={!name.trim()} className="px-2 py-1 rounded bg-ink text-paper text-xs disabled:opacity-40">Add</button>
          </form>
        </div>
      )}
      <Item onClick={run(actions.compare)}>Compare with others…</Item>
      <Item onClick={run(actions.notes)}>Notes and results date</Item>
      <Item onClick={run(actions.copyLink)}>Copy link to send</Item>
      <Item onClick={run(actions.copy)}>Copy ticker</Item>
      <div className="my-1 border-t border-rule" />
      {actions.removeFromList && <Item onClick={run(actions.removeFromList.run)}>Remove from “{actions.removeFromList.name}”</Item>}
      <Item onClick={run(actions.merge)} disabled={!row.removable} title={row.removable ? 'Fold this row into another one, e.g. a duplicate listing' : 'It’s in the portfolio, so merge the other row into it instead'}>
        Merge into another company…
      </Item>
      <Item onClick={run(actions.remove)} disabled={!row.removable} danger title={row.removable ? undefined : 'It’s in the portfolio’s record, so it stays on the list'}>
        Remove from Companies
      </Item>
      {!row.removable && <p className="px-3 pb-1 text-[11px] text-muted">In the portfolio’s record, so it can&apos;t be removed.</p>}
    </div>
  );
}

function Item({ children, onClick, disabled, danger, title, ...rest }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; title?: string; 'aria-expanded'?: boolean }) {
  return (
    <button
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      title={title}
      {...rest}
      className={`w-full flex items-center gap-2 px-3 py-1.5 text-left disabled:opacity-40 disabled:cursor-not-allowed ${danger ? 'text-bad hover:bg-material-bg' : 'text-ink hover:bg-paper'}`}
    >
      {children}
    </button>
  );
}
