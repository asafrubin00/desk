'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function AssessForm({ initial = '' }: { initial?: string }) {
  const router = useRouter();
  const [ticker, setTicker] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = ticker.trim().toUpperCase();
    if (!t) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/assessments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker: t }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Could not start the assessment.');
      router.push(`/a/${json.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="flex gap-2">
        <input
          value={ticker}
          onChange={(e) => setTicker(e.target.value)}
          placeholder="Ticker, e.g. MSFT"
          aria-label="Ticker symbol"
          autoFocus
          className="flex-1 bg-card border border-rule-strong rounded px-4 py-3 text-lg font-mono uppercase placeholder:normal-case placeholder:font-sans placeholder:text-muted focus:outline-none focus:border-accent"
        />
        <button disabled={busy} className="px-5 rounded bg-ink text-paper text-sm font-medium disabled:opacity-60">
          {busy ? 'Reading filings…' : 'Start'}
        </button>
      </div>
      {busy && <p className="text-xs text-muted mt-2">Fetching SEC filings and the current price. The first read of a company takes a few seconds.</p>}
      {error && <p className="text-sm text-bad mt-2">{error}</p>}
    </form>
  );
}
