'use client';

// The portfolio's rules, in words, with an edit form. They drive the alerts and the size checks in assessments.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { BookRules } from '@/lib/books/types';
import { money } from './bits';

const pc = (n: number) => `${+(n * 100).toFixed(1)}%`;

export function RulesEditor({ rules: r, currency }: { rules: BookRules; currency: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState({ dropAlert: pc(r.dropAlert), trimAt: String(r.trimAt), cashFloor: pc(r.cashFloor), maxSingle: pc(r.maxSingle), minTrade: String(r.minTrade) });
  const [err, setErr] = useState<string | null>(null);
  const items = [
    { title: 'Position size', body: `No single company above ${pc(r.maxSingle)} of the portfolio when buying.` },
    { title: 'Review a fall', body: `Look again at anything more than ${pc(r.dropAlert)} below what I paid, against its sell trigger.` },
    { title: 'Trim a winner', body: `Think about trimming a holding once it reaches ${r.trimAt}x its target weight.` },
    { title: 'Cash floor', body: `Keep at least ${pc(r.cashFloor)} in cash.` },
    { title: 'Smallest trade', body: `No trade under ${money(r.minTrade, currency)}, so costs stay small.` },
  ];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = (s: string) => Number(s.replace('%', '')) / 100;
    const res = await fetch('/api/portfolio/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dropAlert: n(v.dropAlert), trimAt: Number(v.trimAt), cashFloor: n(v.cashFloor), maxSingle: n(v.maxSingle), minTrade: Number(v.minTrade) }),
    });
    if (!res.ok) return setErr((await res.json().catch(() => null))?.error ?? 'Could not save.');
    setEditing(false);
    router.refresh();
  }

  if (!editing)
    return (
      <div>
        <ol className="space-y-3">
          {items.map((x, i) => (
            <li key={x.title} className="grid grid-cols-[1.5rem_1fr] text-sm">
              <span className="text-accent font-serif">{i + 1}</span>
              <div>
                <div className="text-ink font-medium">{x.title}</div>
                <div className="text-ink-2">{x.body}</div>
              </div>
            </li>
          ))}
        </ol>
        <button onClick={() => setEditing(true)} className="mt-4 text-xs text-link">Change the rules →</button>
      </div>
    );
  const field = 'field-input px-2.5 py-1.5 text-sm w-full';
  const row = (k: keyof typeof v, label: string) => (
    <label className="text-xs text-muted block">
      {label}
      <input className={field} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
    </label>
  );
  return (
    <form onSubmit={save} className="space-y-3">
      {row('maxSingle', 'Most in one company when buying (%)')}
      {row('dropAlert', 'Review when this far below cost (%)')}
      {row('trimAt', 'Trim at this multiple of target weight')}
      {row('cashFloor', 'Cash floor (%)')}
      {row('minTrade', `Smallest trade (${currency})`)}
      {err && <p className="text-sm text-bad">{err}</p>}
      <div className="flex gap-2">
        <button className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium">Save</button>
        <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 rounded border border-rule text-sm">Cancel</button>
      </div>
    </form>
  );
}
