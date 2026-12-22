'use client';

// A button in the header that opens another Desk, for those allowed (the layout decides; see
// canTransferWatchlists). The address is a personal setting ("desk:other"), set here, never in code.

import { useState } from 'react';

export interface OtherDesk {
  name: string;
  url: string;
}

const ok = (u: string) => /^https:\/\/[^\s/]+\.[^\s/]+(\/\S*)?$/i.test(u.trim());

export function DeskSwitch({ initial }: { initial: OtherDesk | null }) {
  const [desk, setDesk] = useState<OtherDesk | null>(initial);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [error, setError] = useState<string | null>(null);

  const save = async (next: OtherDesk | null) => {
    setError(null);
    const r = await fetch('/api/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'desk:other', value: next }) });
    if (!r.ok) return setError('Could not save.');
    setDesk(next);
    setEditing(false);
  };

  return (
    <div className="relative shrink-0">
      {desk ? (
        <span className="flex items-center gap-1">
          <a href={desk.url} className="px-2 py-1 rounded border border-rule text-xs text-ink-2 hover:text-ink whitespace-nowrap" title={`Open ${desk.name}`}>
            ⇄<span className="hidden sm:inline"> {desk.name}</span>
          </a>
          <button onClick={() => setEditing((e) => !e)} className="hidden sm:inline text-xs text-muted hover:text-ink" aria-label="Change Desk link">
            ⋯
          </button>
        </span>
      ) : (
        <button onClick={() => setEditing((e) => !e)} className="px-2 py-1 rounded border border-dashed border-rule text-xs text-muted hover:text-ink whitespace-nowrap" title="Link another Desk">
          ⇄
        </button>
      )}
      {editing && (
        <div className="absolute left-0 top-full mt-2 z-40 w-72 rounded-lg border border-rule-strong bg-card shadow-xl p-3 space-y-2 text-sm">
          <p className="text-xs text-muted">A button here that opens another Desk. Only you see it.</p>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Name, e.g. My Desk" className="field-input w-full px-2 py-1.5" aria-label="Desk name" />
          <input value={url} onChange={(e) => setUrl(e.target.value)} maxLength={200} placeholder="https://…" className="field-input w-full px-2 py-1.5" aria-label="Desk address" inputMode="url" />
          {error && <p className="text-xs text-bad">{error}</p>}
          <div className="flex items-center gap-2 justify-end">
            {desk && (
              <button onClick={() => void save(null)} className="mr-auto text-xs text-muted hover:text-bad">
                Remove
              </button>
            )}
            <button onClick={() => setEditing(false)} className="px-2.5 py-1 rounded border border-rule text-xs">
              Cancel
            </button>
            <button
              disabled={!name.trim() || !ok(url)}
              onClick={() => void save({ name: name.trim(), url: url.trim().replace(/\/+$/, '') })}
              className="px-2.5 py-1 rounded bg-ink text-paper text-xs font-medium disabled:opacity-50"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
