'use client';

// "Add to watchlist" on a company page: pick a list from a dropdown (lists it's already
// on are greyed out), take it off a list, or create a new list with it on.

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

type List = { id: string; name: string; has: boolean };

export function WatchlistButton({ ticker, initial, compact = false }: { ticker: string; initial: List[]; compact?: boolean }) {
  const router = useRouter();
  const [lists, setLists] = useState(initial);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => setLists(initial), [initial]);
  useEffect(() => {
    if (!open || !compact) return;
    const close = () => setOpen(false);
    window.addEventListener('scroll', close, { passive: true });
    return () => window.removeEventListener('scroll', close);
  }, [open, compact]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  async function send(body: object) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/watchlists/membership', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker, ...body }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not update the watchlist.');
      setLists(j.lists);
      setMsg({ text: j.message });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const on = lists.filter((l) => l.has);
  const free = lists.filter((l) => !l.has);

  return (
    <div ref={box} className="relative inline-block">
      <button
        onClick={(e) => {
          e.stopPropagation();
          // In a table the box would be clipped, so it is placed against the window instead.
          if (compact) {
            const r = e.currentTarget.getBoundingClientRect();
            setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 336)), top: Math.min(r.bottom + 6, window.innerHeight - 330) });
          }
          setOpen((o) => !o);
          setMsg(null);
        }}
        aria-expanded={open}
        title={compact ? (on.length ? `On ${on.map((l) => l.name).join(', ')}. Add to another or remove` : 'Add to a watchlist') : undefined}
        className={compact ? `px-1.5 py-0.5 rounded border text-[11px] whitespace-nowrap ${on.length ? 'border-accent-soft text-accent' : 'border-rule text-muted hover:text-ink'}` : 'px-3 py-1.5 rounded border border-rule-strong text-sm text-ink hover:bg-card'}
      >
        {compact ? (on.length ? `★ ${on.length}` : '+ List') : '+ Add to watchlist'}
        {!compact && on.length > 0 && <span className="ml-2 text-xs text-muted">on {on.length}</span>}
      </button>
      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={compact && at ? { position: 'fixed', left: at.left, top: at.top } : undefined}
          className={`${compact ? '' : 'absolute left-0 sm:left-auto sm:right-0 top-full mt-2'} z-40 w-[min(20rem,calc(100vw-2rem))] text-left rounded-lg border border-rule-strong bg-card shadow-xl p-4 space-y-4`}
        >
          {on.length > 0 && (
            <div>
              <p className="text-xs text-muted mb-1.5">On {on.length === 1 ? 'this list' : 'these lists'}</p>
              <ul className="flex flex-wrap gap-1.5">
                {on.map((l) => (
                  <li key={l.id} className="inline-flex items-center gap-1 rounded-full border border-rule px-2.5 py-0.5 text-xs text-ink">
                    {l.name}
                    <button onClick={() => send({ id: l.id, on: false })} disabled={busy} className="text-muted hover:text-bad disabled:opacity-50" aria-label={`Remove from ${l.name}`} title="Remove from this list">
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <label className="block">
            <span className="block text-xs text-muted mb-1.5">Add to a list</span>
            <select
              value=""
              disabled={busy || !lists.length}
              onChange={(e) => e.target.value && send({ id: e.target.value, on: true })}
              className="field-input w-full px-2.5 py-1.5 text-sm"
            >
              <option value="">{lists.length ? (free.length ? 'Choose a watchlist…' : 'Already on every list') : 'No watchlists yet'}</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id} disabled={l.has}>
                  {l.name}{l.has ? ' · already on this list' : ''}
                </option>
              ))}
            </select>
          </label>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim() && (await send({ name: name.trim() }))) setName('');
            }}
          >
            <span className="block text-xs text-muted mb-1.5">Or start a new list</span>
            <div className="flex gap-2">
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="List name" className="field-input flex-1 min-w-0 px-2.5 py-1.5 text-sm" />
              <button type="submit" disabled={busy || !name.trim()} className="px-3 py-1.5 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
                Create
              </button>
            </div>
          </form>

          {msg && (
            <p role="status" className={`text-xs ${msg.bad ? 'text-bad' : 'text-good'}`}>
              {msg.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
