'use client';

// Playground: paper portfolios ("sketches") we build, back-test and share before any money moves.
// A library of everyone's shared sketches plus your private ones; open one to edit it live.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmDialog, toast } from '@/components/ui/Overlay';
import { useUrlParam } from '@/components/dash/useUrlParam';
import { day } from '@/components/dash/bits';
import type { PortfolioSettings } from '@/lib/assessment';
import { blankSketch, sketchChecks, sketchFromPlan, type Sketch, type SketchData, type Visibility } from '@/lib/sketch';
import { Builder } from './Builder';
import { Results, runSketch } from './Results';
import { money, useHistory } from './useHistory';

type Ccy = 'GBP' | 'USD';

async function call<T>(url: string, method: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string; current?: Sketch }> {
  const res = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  return res.ok ? { ok: true, data: j as T } : { ok: false, status: res.status, error: j.error ?? 'Something went wrong.', current: j.current };
}

export function Playground({ initial, me, names, plan }: { initial: Sketch[]; me: string; names: Record<string, string>; plan: PortfolioSettings }) {
  const router = useRouter();
  const [sketches, setSketches] = useState(initial);
  const [openId, setOpenId] = useUrlParam('sketch');
  const [rawCcy, setCcy] = useUrlParam('ccy', 'GBP');
  const ccy: Ccy = rawCcy === 'USD' ? 'USD' : 'GBP';
  const open = sketches.find((s) => s.id === openId) ?? null;
  const [draft, setDraft] = useState<SketchData | null>(null);
  const [draftOf, setDraftOf] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Sketch | null>(null);
  const [saving, setSaving] = useState(false);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'mine' | 'shared'>('all');

  // A fresh working copy whenever a different sketch is opened.
  if (open && draftOf !== open.id) {
    setDraftOf(open.id);
    setDraft(open.data);
    setConflict(null);
    setCompareId(null);
  }
  const data = open ? (draft ?? open.data) : null;
  const dirty = !!open && !!draft && JSON.stringify(draft) !== JSON.stringify(open.data);
  const compare = sketches.find((s) => s.id === compareId) ?? null;
  const nameOf = (email: string) => names[email.toLowerCase()] ?? email.split('@')[0];

  const tickers = useMemo(() => [...(data?.positions.map((p) => p.ticker) ?? []), ...(compare?.data.positions.map((p) => p.ticker) ?? [])], [data, compare]);
  const history = useHistory(tickers);
  const latest = history.fx?.v.at(-1) ?? null;
  const latestAt = history.fx?.dates.at(-1) ?? null;

  const replace = (s: Sketch) => setSketches((xs) => [s, ...xs.filter((x) => x.id !== s.id)]);

  const save = useCallback(async () => {
    if (!open || !draft || saving) return;
    setSaving(true);
    const r = await call<Sketch>(`/api/sketches/${open.id}`, 'PUT', { version: open.version, data: draft });
    setSaving(false);
    if (r.ok) {
      replace(r.data);
      setDraft(r.data.data);
      setConflict(null);
      toast('Saved');
    } else if (r.status === 409 && r.current) setConflict(r.current);
    else toast(r.error);
  }, [open, draft, saving]);

  // Cmd/Ctrl+S saves; leaving with unsaved changes asks first.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && open) {
        e.preventDefault();
        void save();
      }
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('beforeunload', leave);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('beforeunload', leave);
    };
  }, [save, dirty, open]);

  const create = async (d: SketchData, visibility: Visibility = 'private') => {
    const r = await call<Sketch>('/api/sketches', 'POST', { data: d, visibility });
    if (!r.ok) return toast(r.error);
    replace(r.data);
    setOpenId(r.data.id);
    window.scrollTo({ top: document.getElementById('playground')?.offsetTop ?? 0, behavior: 'smooth' });
  };

  const close = async () => {
    if (dirty && !(await confirmDialog({ title: 'Leave without saving?', body: 'Your changes to this sketch will be lost.', confirm: 'Leave', danger: true }))) return;
    setOpenId(null);
    setDraftOf(null);
    setDraft(null);
  };

  const setVisibility = async (v: Visibility) => {
    if (!open) return;
    const r = await call<Sketch>(`/api/sketches/${open.id}`, 'PUT', { version: open.version, visibility: v });
    if (!r.ok) return r.status === 409 && r.current ? setConflict(r.current) : toast(r.error);
    replace(r.data);
    toast(v === 'shared' ? 'Shared: anyone who can sign in can now see and edit it' : 'Private: only you can see it now');
  };

  const remove = async () => {
    if (!open) return;
    if (!(await confirmDialog({ title: `Delete “${open.data.name}”?`, body: open.visibility === 'shared' ? 'It’s shared, so it disappears for everyone.' : undefined, confirm: 'Delete', danger: true }))) return;
    const r = await call(`/api/sketches/${open.id}`, 'DELETE');
    if (!r.ok) return toast(r.error);
    const gone = open;
    setSketches((xs) => xs.filter((x) => x.id !== gone.id));
    setOpenId(null);
    toast(`Deleted “${gone.data.name}”`, {
      action: {
        label: 'Undo',
        run: async () => {
          const back = await call<Sketch>(`/api/sketches/${gone.id}/restore`, 'POST');
          if (back.ok) replace(back.data);
        },
      },
      ms: 8000,
    });
  };

  const promote = async () => {
    if (!open || !data) return;
    if (dirty) return toast('Save the sketch first, so the plan matches what you see.');
    if (!data.positions.some((p) => p.weight > 0)) return toast('Add some positions first: an empty sketch would wipe the planned holdings.');
    const ok = await confirmDialog({
      title: `Make “${data.name}” the plan?`,
      body: (
        <div className="space-y-2 text-sm">
          <p>The planned holdings, portfolio size and sleeve targets in the settings below are replaced with this sketch’s. Limits, members and other settings stay.</p>
          <p className="text-muted">The position-size checks in assessments will use it straight away. You can undo for a few seconds afterwards.</p>
        </div>
      ),
      confirm: 'Make it the plan',
    });
    if (!ok) return;
    const r = await call<{ previous: PortfolioSettings }>(`/api/sketches/${open.id}/promote`, 'POST');
    if (!r.ok) return toast(r.error);
    router.refresh();
    toast(`“${data.name}” is now the plan`, {
      action: {
        label: 'Undo',
        run: async () => {
          const back = await call('/api/portfolio', 'PUT', r.data.previous);
          if (back.ok) {
            router.refresh();
            toast('Plan restored');
          } else toast(back.error);
        },
      },
      ms: 10_000,
    });
  };

  const canEdit = !!open && (open.visibility === 'shared' || open.owner === me);
  const isOwner = !!open && open.owner === me;
  const checks = data ? sketchChecks(data, plan.limits.maxPositionPct) : [];
  const list = sketches.filter((s) => (filter === 'mine' ? s.owner === me : filter === 'shared' ? s.visibility === 'shared' : true));

  return (
    <section id="playground" className="rounded-xl border border-rule bg-card">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b border-rule">
        <h2 className="font-serif text-2xl text-ink">Playground</h2>
        <span className="text-[10px] font-bold tracking-[0.18em] px-2 py-0.5 rounded border border-caution text-caution">PAPER · NOT REAL MONEY</span>
        <div className="ml-auto flex items-center gap-3">
          {latest && (
            <span className="text-xs text-muted num" title="European Central Bank reference rate, the latest published">
              R{latest.toFixed(2)} per $ · {day(latestAt, { year: false })}
            </span>
          )}
          <div className="inline-flex rounded-full border border-rule-strong p-0.5" role="tablist" aria-label="Currency">
            {(['GBP', 'USD'] as const).map((c) => (
              <button key={c} role="tab" aria-selected={ccy === c} onClick={() => setCcy(c)} className={`px-4 py-1 rounded-full text-sm font-medium transition-colors ${ccy === c ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>
                {c === 'GBP' ? '£ Pound' : '$ Dollar'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!open || !data ? (
        // Library
        <div className="p-5">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <button className="px-3 py-1.5 rounded-md bg-ink text-paper text-sm" onClick={() => create(blankSketch(`${nameOf(me)}’s sketch`))}>
              + New sketch
            </button>
            <button className="px-3 py-1.5 rounded-md border border-rule-strong text-sm text-ink" onClick={() => create(sketchFromPlan(plan))} title="Groups, targets and holdings from the plan settings below">
              Start from the plan
            </button>
            <div className="ml-auto inline-flex rounded-full border border-rule p-0.5 text-xs">
              {(['all', 'mine', 'shared'] as const).map((f) => (
                <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1 rounded-full capitalize ${filter === f ? 'bg-paper text-ink' : 'text-ink-2 hover:text-ink'}`}>
                  {f}
                </button>
              ))}
            </div>
          </div>
          {list.length === 0 ? (
            <p className="text-sm text-muted py-10 text-center">No sketches yet. Start one, or start from the plan below, and see how it would have done.</p>
          ) : (
            <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {list.map((s) => (
                <li key={s.id}>
                  <button onClick={() => setOpenId(s.id)} className="w-full text-left rounded-lg border border-rule bg-paper/40 hover:border-rule-strong hover:bg-paper px-4 py-3 transition-colors">
                    <div className="flex items-start gap-2">
                      <span className="font-medium text-ink flex-1 truncate">{s.data.name}</span>
                      <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${s.visibility === 'shared' ? 'bg-accent/15 text-accent' : 'bg-paper text-muted border border-rule'}`}>{s.visibility}</span>
                    </div>
                    <div className="text-xs text-muted mt-1">
                      {s.data.positions.length} positions · {money(s.data.amountCurrency, s.data.amount)} from {s.data.start.slice(0, 7)}
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      {s.owner === me ? 'Yours' : `${nameOf(s.owner)}’s`} · edited {day(s.updatedAt.slice(0, 10), { year: true })}
                      {s.updatedBy !== s.owner ? ` by ${nameOf(s.updatedBy)}` : ''}
                    </div>
                    {s.data.note && <p className="text-xs text-ink-2 mt-1.5 line-clamp-2">{s.data.note}</p>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        // Editor
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button className="text-sm text-muted hover:text-ink" onClick={close}>
              ← Library
            </button>
            <input
              className="font-serif text-xl text-ink bg-transparent min-w-0 flex-1 max-w-md rounded px-1 focus:outline-none focus:ring-1 focus:ring-rule disabled:opacity-100"
              value={data.name}
              disabled={!canEdit}
              maxLength={80}
              onChange={(e) => setDraft({ ...data, name: e.target.value || 'Untitled' })}
              aria-label="Sketch name"
            />
            <span className="text-xs text-muted">
              {isOwner ? 'Yours' : `${nameOf(open.owner)}’s`}
              {open.visibility === 'shared' && !isOwner ? ' · shared, you can edit' : ''}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
              {isOwner && (
                <div className="inline-flex rounded-full border border-rule p-0.5 text-xs" role="tablist" aria-label="Who can see it">
                  {(['private', 'shared'] as const).map((v) => (
                    <button key={v} role="tab" aria-selected={open.visibility === v} onClick={() => open.visibility !== v && setVisibility(v)} className={`px-3 py-1 rounded-full capitalize ${open.visibility === v ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`} title={v === 'shared' ? 'Everyone who can sign in can see and edit it' : 'Only you can see it'}>
                      {v}
                    </button>
                  ))}
                </div>
              )}
              <button className="px-3 py-1.5 rounded-md border border-rule text-ink-2 hover:text-ink" onClick={() => create({ ...data, name: `Copy of ${data.name}`.slice(0, 80) })}>
                Duplicate
              </button>
              <button className="px-3 py-1.5 rounded-md border border-rule text-ink-2 hover:text-ink" onClick={promote} disabled={!canEdit}>
                Make it the plan
              </button>
              {isOwner && (
                <button className="px-3 py-1.5 rounded-md text-bad hover:bg-material-bg" onClick={remove}>
                  Delete
                </button>
              )}
              {canEdit && (
                <button className="px-4 py-1.5 rounded-md bg-ink text-paper disabled:opacity-40" disabled={!dirty || saving} onClick={save} title="Cmd/Ctrl + S">
                  {saving ? 'Saving…' : dirty ? 'Save' : 'Saved'}
                </button>
              )}
            </div>
          </div>

          {conflict && (
            <div className="rounded-md border border-caution bg-caution/10 px-4 py-3 text-sm flex flex-wrap items-center gap-3">
              <span className="flex-1">
                {nameOf(conflict.updatedBy)} saved a newer version at {new Date(conflict.updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Saving now would overwrite it.
              </span>
              <button
                className="px-3 py-1 rounded border border-rule-strong"
                onClick={() => {
                  replace(conflict);
                  setDraft(conflict.data);
                  setConflict(null);
                }}
              >
                Load theirs
              </button>
              <button
                className="px-3 py-1 rounded bg-ink text-paper"
                onClick={async () => {
                  const mine = draft!;
                  replace(conflict);
                  setConflict(null);
                  await create({ ...mine, name: `${mine.name} (my version)`.slice(0, 80) });
                }}
              >
                Keep mine as a copy
              </button>
            </div>
          )}
          {!canEdit && <p className="text-sm text-muted">This is {nameOf(open.owner)}’s private sketch. Duplicate it to make changes.</p>}

          <textarea
            className="field-input w-full px-3 py-2 text-sm"
            rows={1}
            placeholder="Notes: what's the idea behind this one?"
            value={data.note}
            disabled={!canEdit}
            maxLength={2000}
            onChange={(e) => setDraft({ ...data, note: e.target.value })}
            aria-label="Notes"
          />

          {checks.length > 0 && (
            <ul className="text-sm space-y-1">
              {checks.map((c) => (
                <li key={c.text} className={c.tone === 'bad' ? 'text-bad' : 'text-caution'}>
                  ! {c.text}
                </li>
              ))}
            </ul>
          )}

          <div className="grid xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)] gap-8 items-start">
            <Builder data={data} onChange={setDraft} readOnly={!canEdit} history={history.series} ours={[]} />
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span>Compare with</span>
                <select className="field-input text-xs px-2 py-1" value={compareId ?? ''} onChange={(e) => setCompareId(e.target.value || null)} aria-label="Compare with another sketch">
                  <option value="">nothing</option>
                  {sketches
                    .filter((s) => s.id !== open.id)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.data.name} ({s.owner === me ? 'yours' : nameOf(s.owner)})
                      </option>
                    ))}
                </select>
                {compare && <span>(drawn with this sketch’s amount and start date)</span>}
                {history.loading && <span className="ml-auto animate-pulse">Loading prices…</span>}
              </div>
              <Results data={data} history={history} currency={ccy} compare={compare ? { name: compare.data.name, data: compare.data } : null} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export { runSketch };
