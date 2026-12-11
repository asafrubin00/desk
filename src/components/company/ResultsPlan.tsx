'use client';

// The results plan on a company page: what we look for when it reports, and what we do
// about it. Anyone on the Desk can edit it; every save is in the audit log.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { actionTone, PLAN_ACTIONS, type PlanRule, type ResultsPlan } from '@/lib/plans';

const TONE = {
  good: 'border-good/50 text-good bg-good/10',
  bad: 'border-bad/50 text-bad bg-bad/10',
  caution: 'border-caution/50 text-caution bg-caution/10',
  plain: 'border-rule-strong text-ink-2',
};

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function ResultsPlanPanel({ ticker, initial, nextResults }: { ticker: string; initial: ResultsPlan | null; nextResults: { date: string; label: string } | null }) {
  const router = useRouter();
  const [plan, setPlan] = useState<ResultsPlan | null>(initial);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<{ lookFor: string[]; rules: PlanRule[]; note: string }>(() => blank(initial));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function start() {
    setDraft(blank(plan));
    setEdit(true);
    setErr(null);
  }

  async function send(method: 'PUT' | 'DELETE') {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/companies/${encodeURIComponent(ticker)}/plan`, {
        method,
        headers: method === 'PUT' ? { 'Content-Type': 'application/json' } : undefined,
        body: method === 'PUT' ? JSON.stringify(draft) : undefined,
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? `Couldn't save (error ${r.status}).`);
      setPlan(j.plan);
      setEdit(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (edit)
    return (
      <div className="space-y-4">
        <div>
          <p className="text-xs text-muted mb-1.5">Look for (one per line)</p>
          {draft.lookFor.map((s, i) => (
            <div key={i} className="flex gap-2 mb-1.5">
              <input
                value={s}
                onChange={(e) => setDraft((d) => ({ ...d, lookFor: d.lookFor.map((x, j) => (j === i ? e.target.value : x)) }))}
                placeholder="e.g. Bad-debt provisions as a % of revenue (line in the sand: 14%)"
                className="field-input flex-1 min-w-0 px-2.5 py-1.5 text-sm"
                aria-label={`Look for ${i + 1}`}
              />
              <button onClick={() => setDraft((d) => ({ ...d, lookFor: d.lookFor.filter((_, j) => j !== i) }))} className="text-muted hover:text-bad px-1" aria-label="Remove">×</button>
            </div>
          ))}
          <button onClick={() => setDraft((d) => ({ ...d, lookFor: [...d.lookFor, ''] }))} className="text-xs text-link">+ Add</button>
        </div>
        <div>
          <p className="text-xs text-muted mb-1.5">Then</p>
          {draft.rules.map((r, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap gap-2 mb-1.5 items-start">
              <input
                list="plan-actions"
                value={r.action}
                onChange={(e) => setDraft((d) => ({ ...d, rules: d.rules.map((x, j) => (j === i ? { ...x, action: e.target.value } : x)) }))}
                className="field-input w-40 px-2.5 py-1.5 text-sm"
                aria-label={`Action ${i + 1}`}
              />
              <span className="text-sm text-muted pt-1.5">if</span>
              <textarea
                value={r.when}
                rows={2}
                onChange={(e) => setDraft((d) => ({ ...d, rules: d.rules.map((x, j) => (j === i ? { ...x, when: e.target.value } : x)) }))}
                placeholder="e.g. provisions are flat or below 14% and growth is still strong"
                className="field-input flex-1 min-w-[12rem] px-2.5 py-1.5 text-sm"
                aria-label={`Condition ${i + 1}`}
              />
              <button onClick={() => setDraft((d) => ({ ...d, rules: d.rules.filter((_, j) => j !== i) }))} className="text-muted hover:text-bad px-1 pt-1.5" aria-label="Remove">×</button>
            </div>
          ))}
          <datalist id="plan-actions">{PLAN_ACTIONS.map((a) => <option key={a} value={a} />)}</datalist>
          <button onClick={() => setDraft((d) => ({ ...d, rules: [...d.rules, { action: 'Hold', when: '' }] }))} className="text-xs text-link">+ Add a rule</button>
        </div>
        <label className="block">
          <span className="block text-xs text-muted mb-1.5">Note</span>
          <textarea value={draft.note} rows={2} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} className="field-input w-full px-2.5 py-1.5 text-sm" />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => send('PUT')} disabled={busy} className="px-3 py-1.5 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">Save plan</button>
          <button onClick={() => setEdit(false)} className="text-sm text-muted hover:text-ink">Cancel</button>
          {plan && !plan.draft && (
            <button onClick={() => confirm('Remove our saved plan?') && send('DELETE')} className="ml-auto text-xs text-muted hover:text-bad">Remove saved plan</button>
          )}
        </div>
        {err && <p className="text-sm text-bad">{err}</p>}
      </div>
    );

  if (!plan)
    return (
      <div>
        <p className="text-sm text-ink-2">No plan yet. Write down what you&apos;ll look for when it reports and what you&apos;ll do about it, before the numbers come out.</p>
        <button onClick={start} className="mt-3 px-3 py-1.5 rounded border border-rule-strong text-sm text-ink hover:bg-paper">Write a results plan</button>
      </div>
    );

  return (
    <div className="space-y-4">
      {nextResults && <p className="text-sm text-caution">Reports {nextResults.label}. This is what we agreed to look for.</p>}
      {plan.lookFor.length > 0 && (
        <div>
          <p className="text-xs text-muted mb-1">Look for</p>
          <ol className="list-decimal pl-5 space-y-0.5 text-sm text-ink">
            {plan.lookFor.map((s) => <li key={s}>{s}</li>)}
          </ol>
        </div>
      )}
      {plan.rules.length > 0 && (
        <ul className="space-y-2">
          {plan.rules.map((r, i) => (
            <li key={i} className="flex gap-3 items-start text-sm">
              <span className={`shrink-0 w-32 text-center rounded border px-2 py-0.5 text-xs font-medium ${TONE[actionTone(r.action)]}`}>{r.action}</span>
              <span className="text-ink-2 pt-0.5">{r.when}</span>
            </li>
          ))}
        </ul>
      )}
      {plan.note && <p className="text-xs text-muted">{plan.note}</p>}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <button onClick={start} className="text-link">Edit plan</button>
        <span className="text-muted">
          {plan.draft ? 'Not saved yet: edit and save to make it ours.' : `Saved by ${plan.updatedBy?.split('@')[0]} on ${when(plan.updatedAt!)}.`}
        </span>
      </div>
    </div>
  );
}

function blank(p: ResultsPlan | null) {
  return {
    lookFor: p?.lookFor.length ? [...p.lookFor] : [''],
    rules: p?.rules.length ? p.rules.map((r) => ({ ...r })) : [{ action: 'Buy', when: '' }, { action: 'Sell', when: '' }, { action: 'Hold', when: 'Anything else.' }],
    note: p?.note ?? '',
  };
}
