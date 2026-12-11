'use client';

// The left side of the Playground: amount, start date, rebalancing, and groups of positions with sliders.

import { AddCompany } from '@/components/dash/AddCompany';
import { canonTicker } from '@/lib/ticker';
import { uid, type SketchData, type SketchGroup, type SketchPosition } from '@/lib/sketch';
import { money } from './useHistory';
import type { Hist } from './useHistory';

const pc = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;

export function Builder({ data, onChange, readOnly, history, ours }: { data: SketchData; onChange: (d: SketchData) => void; readOnly: boolean; history: Record<string, Hist>; ours: { ticker: string; name: string }[] }) {
  const set = (patch: Partial<SketchData>) => onChange({ ...data, ...patch });
  const setPos = (id: string, patch: Partial<SketchPosition>) => set({ positions: data.positions.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const setGroup = (id: string, patch: Partial<SketchGroup>) => set({ groups: data.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });
  const allocated = data.positions.reduce((a, p) => a + p.weight, 0);
  const cash = 1 - allocated;
  const today = new Date().toISOString().slice(0, 10);

  const spread = (g: SketchGroup) => {
    const inG = data.positions.filter((p) => p.group === g.id);
    if (!inG.length) return;
    const pot = g.target ?? inG.reduce((a, p) => a + p.weight, 0);
    const each = Math.floor((pot / inG.length) * 1000) / 1000;
    set({ positions: data.positions.map((p) => (p.group === g.id ? { ...p, weight: each } : p)) });
  };

  return (
    <fieldset disabled={readOnly} className="space-y-5 min-w-0">
      {/* Settings */}
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label className="col-span-2 sm:col-span-1">
          <span className="block text-xs text-muted mb-1">Amount invested</span>
          <span className="flex gap-1.5">
            <select className="field-input px-2 py-1.5" value={data.amountCurrency} onChange={(e) => set({ amountCurrency: e.target.value as 'GBP' | 'USD' })} aria-label="Amount currency">
              <option value="GBP">£</option>
              <option value="USD">$</option>
            </select>
            <input
              className="field-input px-2 py-1.5 w-full num"
              inputMode="numeric"
              value={data.amount.toLocaleString('en-GB')}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/[^\d.]/g, ''));
                if (Number.isFinite(n) && n > 0) set({ amount: n });
              }}
              aria-label="Amount invested"
            />
          </span>
        </label>
        <label className="col-span-2 sm:col-span-1">
          <span className="block text-xs text-muted mb-1">As if we’d invested on</span>
          <input type="date" className="field-input px-2 py-1.5 w-full num" min="2016-02-01" max={today} value={data.start} onChange={(e) => e.target.value && set({ start: e.target.value })} aria-label="Start date" />
        </label>
        <div className="col-span-2">
          <span className="block text-xs text-muted mb-1">Rebalance back to these weights</span>
          <div className="inline-flex rounded-full border border-rule p-0.5 text-xs">
            {(['none', 'quarterly', 'yearly'] as const).map((r) => (
              <button key={r} type="button" onClick={() => set({ rebalance: r })} className={`px-3 py-1 rounded-full ${data.rebalance === r ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>
                {r === 'none' ? 'Never (buy and hold)' : r === 'quarterly' ? 'Every quarter' : 'Every year'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Allocation bar */}
      <div>
        <div className="flex h-2 rounded-full overflow-hidden bg-paper border border-rule" aria-hidden>
          {data.groups.map((g, gi) => {
            const w = data.positions.filter((p) => p.group === g.id).reduce((a, p) => a + p.weight, 0);
            return <div key={g.id} style={{ width: `${Math.min(100, w * 100)}%`, background: `var(--series-${gi + 1})` }} />;
          })}
        </div>
        <div className="flex justify-between text-xs mt-1">
          <span className="text-muted">Allocated {pc(allocated)}</span>
          <span className={cash < -0.0005 ? 'text-bad font-medium' : 'text-muted'}>{cash < -0.0005 ? `Over by ${pc(-cash)}` : `Cash ${pc(cash)} · ${money(data.amountCurrency, cash * data.amount)}`}</span>
        </div>
      </div>

      {/* Groups */}
      {data.groups.map((g, gi) => {
        const inG = data.positions.filter((p) => p.group === g.id);
        const sum = inG.reduce((a, p) => a + p.weight, 0);
        return (
          <section key={g.id} className="rounded-lg border border-rule bg-paper/40">
            <header className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-rule">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: `var(--series-${gi + 1})` }} aria-hidden />
              <input className="bg-transparent font-semibold text-sm text-ink min-w-0 w-36 focus:outline-none focus:ring-1 focus:ring-rule rounded px-1" value={g.label} maxLength={60} onChange={(e) => setGroup(g.id, { label: e.target.value || 'Group' })} aria-label="Group name" />
              <span className="text-xs text-ink num">{pc(sum)}</span>
              <label className="text-xs text-muted flex items-center gap-1">
                target
                <input
                  className="field-input w-14 px-1.5 py-0.5 text-xs num"
                  inputMode="decimal"
                  placeholder="-"
                  value={g.target === null ? '' : String(Math.round(g.target * 1000) / 10)}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    const n = Number(v);
                    setGroup(g.id, { target: v === '' ? null : Number.isFinite(n) ? Math.max(0, Math.min(100, n)) / 100 : g.target });
                  }}
                  aria-label={`${g.label} target %`}
                />
                %
              </label>
              <select className="field-input text-xs px-1.5 py-0.5" value={g.sleeve} onChange={(e) => setGroup(g.id, { sleeve: e.target.value as SketchGroup['sleeve'] })} aria-label="Counts as IPS sleeve" title="Which IPS sleeve this group counts towards when the sketch becomes the plan">
                <option value="core">counts as Core</option>
                <option value="active">counts as Active</option>
                <option value="asymmetric">counts as Asymmetric</option>
              </select>
              <span className="ml-auto flex gap-2 text-xs">
                {inG.length > 1 && (
                  <button type="button" className="text-muted hover:text-ink" onClick={() => spread(g)} title={g.target !== null ? 'Split the group target equally' : 'Split the group total equally'}>
                    Even out
                  </button>
                )}
                {data.groups.length > 1 && (
                  <button
                    type="button"
                    className="text-muted hover:text-bad"
                    onClick={() => {
                      const into = data.groups.find((x) => x.id !== g.id)!;
                      set({ groups: data.groups.filter((x) => x.id !== g.id), positions: data.positions.map((p) => (p.group === g.id ? { ...p, group: into.id } : p)) });
                    }}
                    title={inG.length ? `Remove the group; its positions move to ${data.groups.find((x) => x.id !== g.id)!.label}` : 'Remove the group'}
                  >
                    Remove group
                  </button>
                )}
              </span>
            </header>
            <ul className="divide-y divide-rule">
              {inG.map((p) => {
                const h = history[p.ticker];
                return (
                  <li key={p.id} className="px-3 py-2">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-ink truncate flex-1 min-w-0">
                        {p.name || p.ticker} <span className="text-xs text-muted">{p.ticker}</span>
                        {h && !h.dates.length && <span className="text-xs text-bad ml-1.5">no price history</span>}
                        {h && h.dates.length > 0 && h.dates[0] > data.start && <span className="text-xs text-caution ml-1.5">listed {h.dates[0].slice(0, 7)}</span>}
                        {h && h.dates.length > 0 && !h.dividends && <span className="text-xs text-muted ml-1.5" title={h.source}>price only</span>}
                      </span>
                      <select className="field-input text-xs px-1 py-0.5 max-w-28" value={p.group} onChange={(e) => setPos(p.id, { group: e.target.value })} aria-label="Move to group">
                        {data.groups.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.label}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="text-muted hover:text-bad text-xs px-1" onClick={() => set({ positions: data.positions.filter((x) => x.id !== p.id) })} aria-label={`Remove ${p.ticker}`} title="Remove">
                        ✕
                      </button>
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <input type="range" min={0} max={p.weight > 0.5 ? 1 : 0.5} step={0.0025} value={p.weight} onChange={(e) => setPos(p.id, { weight: Number(e.target.value) })} className="flex-1 accent-[var(--accent)]" aria-label={`${p.ticker} weight`} />
                      <span className="flex items-center gap-0.5">
                        <input
                          className="field-input w-16 px-1.5 py-0.5 text-xs text-right num"
                          inputMode="decimal"
                          value={String(Math.round(p.weight * 10000) / 100)}
                          onChange={(e) => {
                            const n = Number(e.target.value);
                            if (Number.isFinite(n)) setPos(p.id, { weight: Math.max(0, Math.min(100, n)) / 100 });
                          }}
                          aria-label={`${p.ticker} weight %`}
                        />
                        <span className="text-xs text-muted">%</span>
                      </span>
                      <span className="text-xs text-ink-2 num w-16 text-right">{money(data.amountCurrency, p.weight * data.amount)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
            {!readOnly && (
              <div className="px-3 py-2">
                <AddCompany
                  compact
                  busy={false}
                  placeholder={`+ Add a company or ETF to ${g.label}`}
                  ours={ours}
                  exclude={inG.map((p) => p.ticker)}
                  onAdd={(m) => {
                    const free = Math.max(0, 1 - allocated);
                    const w = Math.min(0.05, Math.round(free * 400) / 400);
                    set({ positions: [...data.positions, { id: uid(), ticker: canonTicker(m.ticker), name: m.name, group: g.id, weight: w }] });
                  }}
                />
              </div>
            )}
          </section>
        );
      })}
      {!readOnly && data.groups.length < 12 && (
        <button type="button" className="text-sm text-link" onClick={() => set({ groups: [...data.groups, { id: uid(), label: `Group ${data.groups.length + 1}`, sleeve: 'active', target: null }] })}>
          + Add a group
        </button>
      )}
    </fieldset>
  );
}
