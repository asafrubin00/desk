'use client';

// Pick and order a watchlist's columns: tick to show, drag (or use the arrows) to reorder.

import { useEffect, useRef, useState } from 'react';
import { COLUMNS, COLUMN_BY_ID, DEFAULT_COLUMNS } from './columns';

export function ColumnsMenu({ value, onChange }: { value: string[]; onChange: (cols: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const shown = value.filter((id) => COLUMN_BY_ID.has(id));
  const hidden = COLUMNS.filter((c) => !shown.includes(c.id));
  const move = (id: string, to: number) => {
    const list = shown.filter((x) => x !== id);
    list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
    onChange(list);
  };
  const groups = [...new Set(hidden.map((c) => c.group))];

  return (
    <div className="relative" ref={box}>
      <button onClick={() => setOpen((o) => !o)} className="text-xs text-link" aria-expanded={open} aria-haspopup="dialog">
        Columns
      </button>
      {open && (
        <div role="dialog" aria-label="Choose columns" className="absolute right-0 top-6 z-40 w-[min(92vw,560px)] rounded-lg border border-rule-strong bg-card shadow-2xl p-4 text-sm">
          <div className="grid sm:grid-cols-2 gap-5">
            <div>
              <div className="text-xs text-muted mb-1.5">Showing, in order (drag to reorder)</div>
              <ul className="space-y-0.5">
                {shown.map((id, i) => {
                  const c = COLUMN_BY_ID.get(id)!;
                  return (
                    <li
                      key={id}
                      draggable={!c.fixed || true}
                      onDragStart={() => setDrag(id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (drag && drag !== id) move(drag, i);
                        setDrag(null);
                      }}
                      className={`flex items-center gap-2 px-2 py-1 rounded border ${drag === id ? 'border-accent bg-paper' : 'border-transparent hover:bg-paper'} cursor-grab`}
                    >
                      <span className="text-muted select-none" aria-hidden>
                        ⋮⋮
                      </span>
                      <label className="flex items-center gap-2 flex-1 min-w-0">
                        <input type="checkbox" checked disabled={c.fixed} onChange={() => onChange(shown.filter((x) => x !== id))} />
                        <span className="truncate">{c.label}</span>
                      </label>
                      <button className="text-muted hover:text-ink px-1 disabled:opacity-20" disabled={i === 0} onClick={() => move(id, i - 1)} aria-label={`Move ${c.label} up`}>
                        ↑
                      </button>
                      <button className="text-muted hover:text-ink px-1 disabled:opacity-20" disabled={i === shown.length - 1} onClick={() => move(id, i + 1)} aria-label={`Move ${c.label} down`}>
                        ↓
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="max-h-[50vh] overflow-y-auto pr-1">
              <div className="text-xs text-muted mb-1.5">Add</div>
              {groups.map((g) => (
                <div key={g} className="mb-2">
                  <div className="text-[11px] uppercase tracking-wide text-muted mt-1">{g}</div>
                  {hidden
                    .filter((c) => c.group === g)
                    .map((c) => (
                      <label key={c.id} className="flex items-center gap-2 px-2 py-0.5 rounded hover:bg-paper" title={c.hint}>
                        <input type="checkbox" checked={false} onChange={() => onChange([...shown, c.id])} />
                        <span>{c.label}</span>
                      </label>
                    ))}
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-between mt-3 pt-3 border-t border-rule text-xs">
            <button className="text-muted hover:text-ink" onClick={() => onChange(DEFAULT_COLUMNS)}>
              Reset to default
            </button>
            <span className="text-muted">Saved for you only, on every device.</span>
          </div>
        </div>
      )}
    </div>
  );
}
