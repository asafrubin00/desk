'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { date, displayName } from './format';

export function RemovedAssessments({ rows }: { rows: { id: string; ticker: string; company: string; updated_at: string; updated_by: string }[] }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!rows.length) return null;

  async function restore(id: string) {
    setBusy(id);
    setErr(null);
    const res = await fetch(`/api/assessments/${id}/archive`, { method: 'DELETE' });
    setBusy(null);
    if (!res.ok) return setErr((await res.json()).error ?? 'Could not restore.');
    router.refresh();
  }

  return (
    <details className="mt-8">
      <summary className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 cursor-pointer">Removed ({rows.length})</summary>
      <p className="text-xs text-muted mt-2 mb-2">Nothing here is deleted. Restore puts an assessment back in the list with all its work and saved versions.</p>
      {err && <p className="text-sm text-bad mb-2">{err}</p>}
      <ul className="divide-y divide-rule border-y border-rule">
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline gap-4 py-2.5 px-2 -mx-2">
            <span className="font-mono text-sm w-16 text-ink-2">{r.ticker}</span>
            <span className="flex-1 text-sm text-muted truncate">{displayName(r.company)}</span>
            <span className="text-xs text-muted hidden sm:inline">removed {date(r.updated_at)} by {r.updated_by.split('@')[0]}</span>
            <button onClick={() => restore(r.id)} disabled={busy === r.id} className="text-xs text-link disabled:opacity-50">
              {busy === r.id ? 'Restoring…' : 'Restore'}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
