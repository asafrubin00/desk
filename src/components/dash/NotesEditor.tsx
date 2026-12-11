'use client';

// Edits the notes on a holding: bucket, target weight, thesis, sell trigger, what to watch.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { HoldingView } from '@/lib/server/books';

export function NotesEditor({ holding: h, onClose }: { holding: HoldingView; onClose: () => void }) {
  const router = useRouter();
  const [bucket, setBucket] = useState(h.bucket);
  const [target, setTarget] = useState(h.target ? String(+(h.target * 100).toFixed(2)) : '');
  const [why, setWhy] = useState(h.why);
  const [trigger, setTrigger] = useState(h.trigger);
  const [watch, setWatch] = useState(h.watch);
  const [plan, setPlan] = useState(h.plan);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const res = await fetch('/api/portfolio/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: h.ticker, bucket, target: target ? Number(target) / 100 : 0, why, trigger, watch, plan }),
    });
    setBusy(false);
    if (!res.ok) return setErr((await res.json().catch(() => null))?.error ?? 'Could not save.');
    onClose();
    router.refresh();
  }

  const field = 'field-input px-2.5 py-1.5 text-sm w-full';
  const area = (label: string, v: string, set: (s: string) => void, hint: string) => (
    <label className="text-xs text-muted block">
      {label}
      <textarea className={field} rows={2} value={v} onChange={(e) => set(e.target.value)} placeholder={hint} />
    </label>
  );
  return (
    <form onSubmit={save} onClick={(e) => e.stopPropagation()} className="space-y-3 max-w-4xl">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-xs text-muted">
          Bucket
          <select className={field} value={bucket} onChange={(e) => setBucket(e.target.value as typeof bucket)}>
            <option value="core">Core: buy and hold</option>
            <option value="opportunistic">Opportunistic: shorter-term idea</option>
          </select>
        </label>
        <label className="text-xs text-muted">
          Target weight (% of portfolio, blank for none)
          <input type="number" step="any" min="0" max="100" className={field} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {area('Thesis', why, setWhy, 'Why I own it, in a sentence or two.')}
        {area('Sell trigger', trigger, setTrigger, 'What would make me sell.')}
        {area('Key data', watch, setWatch, 'What to look at when it reports.')}
        {area('Action', plan, setPlan, 'What I do after results.')}
      </div>
      {err && <p className="text-sm text-bad">{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={onClose} className="px-4 py-2 rounded border border-rule text-sm">Cancel</button>
      </div>
    </form>
  );
}
