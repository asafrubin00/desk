'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** "Synced 14:05 · Sync now", for pulling the latest from Trading 212 without waiting for the hourly sync. */
export function SyncButton({ last, error }: { last: string | null; error: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function sync() {
    setBusy(true);
    setMsg(null);
    const res = await fetch('/api/portfolio/sync', { method: 'POST' });
    const j = await res.json().catch(() => null);
    setBusy(false);
    if (!res.ok) return setMsg(j?.error ?? 'Sync failed.');
    setMsg(j?.added ? `${j.added} new line${j.added === 1 ? '' : 's'}` : 'Up to date');
    router.refresh();
  }
  const stamp = last ? new Date(last).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) : 'never';
  return (
    <div className="text-xs text-muted flex items-center gap-3">
      <span className={error && !msg ? 'text-bad' : ''} title={error ?? undefined}>
        {msg ?? (error ? 'Last sync failed' : `Trading 212 synced ${stamp}`)}
      </span>
      <button onClick={sync} disabled={busy} className="px-3 py-1.5 rounded border border-rule hover:text-ink disabled:opacity-50">
        {busy ? 'Syncing…' : 'Sync now'}
      </button>
    </div>
  );
}
