'use client';

// Export a watchlist (all of it, or ticked companies) as text to copy or download, and import
// one by pasting or choosing a file. See lib/watchlist-transfer.ts for the format.

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Watchlist } from '@/lib/server/companies';
import { copyText, toast } from '@/components/ui/Overlay';
import { narrowExport, parseTransfer, type TransferFile } from '@/lib/watchlist-transfer';

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="transfer-title" className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl border border-rule-strong bg-card shadow-2xl">
        <h2 id="transfer-title" className="px-5 pt-5 text-base font-medium text-ink">{title}</h2>
        <div className="px-5 py-3 overflow-y-auto text-sm text-ink-2 space-y-3">{children}</div>
        <div className="px-5 pb-5 pt-2 flex flex-wrap justify-end gap-2">{footer}</div>
      </div>
    </div>
  );
}

const btn = 'px-3 py-1.5 rounded border border-rule-strong text-sm text-ink-2 hover:text-ink disabled:opacity-50';
const primary = 'px-3 py-1.5 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50';

/** Ticks for each company, with All / None. */
function Picker({ items, picked, setPicked }: { items: { ticker: string; name?: string; extra?: string }[]; picked: Set<string>; setPicked: (s: Set<string>) => void }) {
  return (
    <div className="rounded border border-rule">
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-rule text-xs">
        <span className="text-muted">
          {picked.size} of {items.length} chosen
        </span>
        <button className="text-link ml-auto" onClick={() => setPicked(new Set(items.map((i) => i.ticker)))}>All</button>
        <button className="text-link" onClick={() => setPicked(new Set())}>None</button>
      </div>
      <ul className="max-h-60 overflow-y-auto py-1">
        {items.map((i) => (
          <li key={i.ticker}>
            <label className="flex items-center gap-2 px-3 py-0.5 hover:bg-paper/70 cursor-pointer">
              <input
                type="checkbox"
                checked={picked.has(i.ticker)}
                onChange={(e) => {
                  const s = new Set(picked);
                  if (e.target.checked) s.add(i.ticker);
                  else s.delete(i.ticker);
                  setPicked(s);
                }}
              />
              <span className="font-medium text-ink w-20 shrink-0">{i.ticker}</span>
              <span className="truncate">{i.name ?? ''}</span>
              {i.extra && <span className="ml-auto text-xs text-muted whitespace-nowrap">{i.extra}</span>}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Toggle = ({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: ReactNode }) => (
  <label className="inline-flex items-center gap-1.5 cursor-pointer">
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
    {children}
  </label>
);

const fileName = (name: string) => `watchlist-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export'}.json`;

/** `names`: company names as the page shows them, for companies saved without one. */
export function ExportDialog({ list, names, onClose }: { list: Watchlist; names: Map<string, string>; onClose: () => void }) {
  const [saved, setSaved] = useState<TransferFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set(list.tickers));
  const [notes, setNotes] = useState(true);
  const [tags, setTags] = useState(true);

  useEffect(() => {
    let live = true;
    fetch(`/api/watchlists/transfer?id=${encodeURIComponent(list.id)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) setError(j.error ?? 'Could not prepare the export.');
        else setSaved(j as TransferFile);
      })
      .catch(() => live && setError('Could not prepare the export.'));
    return () => {
      live = false;
    };
  }, [list.id]);

  const file = useMemo(() => (saved ? { ...saved, items: saved.items.map((i) => ({ ...i, name: i.name ?? names.get(i.ticker) })) } : null), [saved, names]);
  const text = useMemo(() => (file ? JSON.stringify(narrowExport(file, { tickers: [...picked], notes, tags }), null, 2) : ''), [file, picked, notes, tags]);
  const withNotes = file?.items.filter((i) => i.note).length ?? 0;
  const none = picked.size === 0;

  return (
    <Modal
      title={`Export “${list.name}”`}
      onClose={onClose}
      footer={
        <>
          <button className={btn} onClick={onClose}>Close</button>
          <button
            className={btn}
            disabled={!file || none}
            onClick={() => {
              const a = document.createElement('a');
              a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
              a.download = fileName(list.name);
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              toast('Downloaded.');
            }}
          >
            Download file
          </button>
          <button className={primary} disabled={!file || none} onClick={() => void copyText(text, `Copied ${picked.size} compan${picked.size === 1 ? 'y' : 'ies'}. Paste it into Import watchlist on the other Desk.`)}>
            Copy
          </button>
        </>
      }
    >
      <p>Choose what to export, then copy it or download a file. Only what you choose leaves this page, and only when you paste or send it yourself.</p>
      {error && <p className="text-bad">{error}</p>}
      {!file && !error && <p className="text-muted">Preparing…</p>}
      {file && (
        <>
          <Picker items={file.items.map((i) => ({ ticker: i.ticker, name: i.name, extra: [i.tags?.join(', '), i.note ? 'note' : ''].filter(Boolean).join(' · ') }))} picked={picked} setPicked={setPicked} />
          <div className="flex flex-wrap gap-4 text-xs">
            <Toggle on={notes} set={setNotes}>
              Include notes{withNotes ? ` (${withNotes})` : ''}
            </Toggle>
            <Toggle on={tags} set={setTags}>
              Include tags
            </Toggle>
          </div>
        </>
      )}
    </Modal>
  );
}

export function ImportDialog({ watchlists, onClose, onDone }: { watchlists: Watchlist[]; onClose: () => void; onDone: (id: string) => void }) {
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseTransfer(text) : null), [text]);
  const items = useMemo(() => (parsed?.ok ? parsed.items : []), [parsed]);
  // Everything is ticked until unticked; a new paste starts afresh.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const picked = useMemo(() => new Set(items.map((i) => i.ticker).filter((t) => !unticked.has(t))), [items, unticked]);
  const setPicked = (s: Set<string>) => setUnticked(new Set(items.map((i) => i.ticker).filter((t) => !s.has(t))));
  const paste = (v: string) => {
    setText(v);
    setUnticked(new Set());
    setError(null);
  };
  const [target, setTarget] = useState<string>('new');
  const [name, setName] = useState('');
  const suggested = (parsed?.ok && parsed.name) || 'Imported';
  const [notes, setNotes] = useState(true);
  const [tags, setTags] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = watchlists.find((w) => w.id === target);
  const listName = target === 'new' ? name.trim() || suggested : (existing?.name ?? '');
  const sameName = target === 'new' ? watchlists.find((w) => w.name.toLowerCase() === listName.toLowerCase()) : undefined;
  const onList = new Set((existing ?? sameName)?.tickers ?? []);
  const hasNotes = items.some((i) => i.note);
  const hasTags = items.some((i) => i.tags?.length);

  async function readFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 2_000_000) return setError('That file is too big for a watchlist export.');
    paste(await f.text());
  }

  async function run() {
    setBusy(true);
    setError(null);
    const res = await fetch('/api/watchlists/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, tickers: [...picked], target: target === 'new' ? { name: listName } : { id: target }, notes, tags }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(j.error ?? 'Could not import.');
    const bits = [`${j.added} added`, j.already ? `${j.already} already there` : '', j.notes ? `${j.notes} note${j.notes === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
    toast(`${j.created ? 'Created' : 'Updated'} “${j.name}”: ${bits}.`);
    onDone(j.id);
  }

  return (
    <Modal
      title="Import watchlist"
      onClose={onClose}
      footer={
        <>
          <button className={btn} onClick={onClose}>Cancel</button>
          <button className={primary} disabled={busy || !parsed?.ok || picked.size === 0 || !listName} onClick={() => void run()}>
            {busy ? 'Importing…' : `Import ${picked.size || ''} into “${listName}”`}
          </button>
        </>
      }
    >
      <p>Paste a watchlist you exported from a Desk, or any list of tickers (MSFT, AAPL…), or choose an exported file. Companies are added; nothing is removed.</p>
      <textarea
        value={text}
        onChange={(e) => paste(e.target.value)}
        placeholder="Paste here"
        rows={4}
        className="w-full rounded border border-rule-strong bg-paper px-2 py-1.5 font-mono text-xs text-ink"
        aria-label="Exported watchlist or tickers"
      />
      <input type="file" accept=".json,.txt,.csv,application/json,text/plain" onChange={(e) => void readFile(e.target.files?.[0])} className="text-xs" aria-label="Choose an exported file" />
      {parsed && !parsed.ok && <p className="text-bad">{parsed.error}</p>}
      {parsed?.ok && (
        <>
          <Picker items={items.map((i) => ({ ticker: i.ticker, name: i.name, extra: onList.has(i.ticker) ? 'already on list' : [i.tags?.join(', '), i.note ? 'note' : ''].filter(Boolean).join(' · ') }))} picked={picked} setPicked={setPicked} />
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Into</span>
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="rounded border border-rule-strong bg-paper px-2 py-1 text-sm text-ink">
              <option value="new">A new list</option>
              {watchlists.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            {target === 'new' && (
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder={suggested} maxLength={60} className="flex-1 min-w-[10rem] rounded border border-rule-strong bg-paper px-2 py-1 text-sm text-ink" aria-label="New list name" />
            )}
          </div>
          {sameName && <p className="text-xs text-muted">There’s already a list called “{sameName.name}”; they’ll be added to it.</p>}
          {(hasNotes || hasTags) && (
            <div className="flex flex-wrap gap-4 text-xs">
              {hasNotes && (
                <Toggle on={notes} set={setNotes}>
                  Bring notes (added below any note already here)
                </Toggle>
              )}
              {hasTags && (
                <Toggle on={tags} set={setTags}>
                  Bring tags
                </Toggle>
              )}
            </div>
          )}
        </>
      )}
      {error && <p className="text-bad">{error}</p>}
    </Modal>
  );
}

/** Follow a list from another Desk by pasting its list link (see lib/server/watchlist-follow.ts). */
export function FollowDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/watchlists/follow', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ link }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? 'Could not follow that list.');
      toast(`Following “${j.name}”.`);
      onDone(j.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="Follow a list"
      onClose={onClose}
      footer={
        <>
          <button className={btn} onClick={onClose}>Cancel</button>
          <button className={primary} disabled={busy || !link.trim()} onClick={() => void go()}>
            {busy ? 'Following…' : 'Follow'}
          </button>
        </>
      }
    >
      <p>
        Paste a list link from another Desk (Export, then “Keep a copy up to date instead”). A copy of that list appears here and updates itself about every 10 minutes while you use the Desk: companies added and removed, and tags. Changes made to the copy here are replaced at the next sync.
      </p>
      <textarea value={link} onChange={(e) => setLink(e.target.value)} rows={2} placeholder="https://…/api/widget/list#…" className="field-input w-full px-2.5 py-2 text-xs font-mono" aria-label="List link" />
      {error && <p className="text-bad">{error}</p>}
    </Modal>
  );
}
