'use client';

import { useState } from 'react';
import type { Holding, PortfolioSettings } from '@/lib/assessment';
import { Card, NumInput, SectionTitle } from './ui';
import { money, pct } from './format';

const blank = (): Holding => ({ id: crypto.randomUUID(), name: '', ticker: '', kind: 'direct', sleeve: 'core', value: 0, sector: '', lookThrough: {}, note: '' });

function parseLookThrough(s: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of s.split(',')) {
    const m = part.trim().match(/^([A-Za-z.\-]+)\s+([\d.]+)%?$/);
    if (m) out[m[1].toUpperCase()] = Number(m[2]) / 100;
  }
  return out;
}
const fmtLookThrough = (r: Record<string, number>) => Object.entries(r).map(([k, v]) => `${k} ${+(v * 100).toFixed(2)}%`).join(', ');

export function PortfolioEditor({ initial }: { initial: PortfolioSettings }) {
  const [p, setP] = useState(initial);
  const [lt, setLt] = useState<Record<string, string>>(() => Object.fromEntries(initial.holdings.map((h) => [h.id, fmtLookThrough(h.lookThrough)])));
  const [msg, setMsg] = useState<string | null>(null);
  const [fxHint, setFxHint] = useState<string | null>(null);
  const set = (patch: Partial<PortfolioSettings>) => setP((x) => ({ ...x, ...patch }));
  const setH = (id: string, patch: Partial<Holding>) => set({ holdings: p.holdings.map((h) => (h.id === id ? { ...h, ...patch } : h)) });
  const t = p.targets;
  const sum = t.core + t.active + t.asymmetric + t.cash;
  const invested = p.holdings.reduce((s, h) => s + h.value, 0);
  const bySleeve = (s: string) => p.holdings.filter((h) => h.sleeve === s).reduce((x, h) => x + h.value, 0);

  async function save() {
    setMsg(null);
    const body = { ...p, holdings: p.holdings.map((h) => ({ ...h, lookThrough: h.kind === 'etf' ? parseLookThrough(lt[h.id] ?? '') : {} })) };
    const res = await fetch('/api/portfolio', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json();
    setMsg(res.ok ? `Saved ${new Date().toLocaleTimeString('en-GB')}.` : json.error);
  }
  async function suggestFx() {
    const res = await fetch(`/api/fx?ccy=${p.baseCurrency}`);
    const j = await res.json();
    setFxHint(j.rate ? `Provider rate: ${j.rate.toFixed(4)} ${p.baseCurrency}/USD at ${new Date(j.asOf).toLocaleString('en-GB')} (${j.provider}).` : `No rate available: ${j.error ?? 'unknown'}`);
  }

  return (
    <div>
      <SectionTitle sub="Planned size, sleeve targets, limits and holdings for the plan. Assessments use these to check whether a proposed position fits.">Portfolio settings</SectionTitle>
      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Size and currency">
          <div className="space-y-3 text-sm">
            <label className="flex items-center justify-between gap-2">Planned portfolio size <NumInput ariaLabel="Portfolio size" value={p.totalSize} onChange={(v) => set({ totalSize: v ?? 0 })} width="w-36" suffix={p.baseCurrency} step={100000} /></label>
            <label className="flex items-center justify-between gap-2">
              Base currency
              <input className="field-input w-20 px-2 py-1 text-sm uppercase" value={p.baseCurrency} onChange={(e) => set({ baseCurrency: e.target.value.toUpperCase().slice(0, 3) })} aria-label="Base currency" />
            </label>
            <label className="flex items-center justify-between gap-2">
              FX rate ({p.baseCurrency} per USD)
              <span className="flex items-center gap-2">
                <button type="button" className="text-xs text-link" onClick={suggestFx}>fetch rate</button>
                <NumInput ariaLabel="FX rate" value={p.fxPerUsd} onChange={(v) => set({ fxPerUsd: v })} step={0.01} suffix="" />
              </span>
            </label>
            {fxHint && <p className="text-xs text-muted">{fxHint} Enter it above to use it; the rate you enter is the one assessments use.</p>}
            <label className="flex items-center justify-between gap-2">Stress test: position falls by <NumInput ariaLabel="Stress drawdown" pct value={p.stressDrawdown} onChange={(v) => set({ stressDrawdown: v ?? 0.5 })} step={5} /></label>
          </div>
        </Card>
        <Card title="Sleeve targets (working)" aside={Math.abs(sum - 1) > 0.001 ? <span className="text-bad">total {pct(sum)}</span> : 'total 100%'}>
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-muted"><th className="text-left font-medium">Sleeve</th><th className="text-right font-medium">Target</th><th className="text-right font-medium">Entered holdings</th></tr></thead>
            <tbody>
              {(['core', 'active', 'asymmetric', 'cash'] as const).map((s) => (
                <tr key={s} className="border-b border-rule/70">
                  <td className="py-1.5 capitalize">{s}</td>
                  <td className="text-right"><NumInput ariaLabel={`${s} target`} pct value={t[s]} onChange={(v) => set({ targets: { ...t, [s]: v ?? 0 } })} width="w-20" /></td>
                  <td className="text-right calc">{p.totalSize ? pct(bySleeve(s) / p.totalSize) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-muted mt-2">Holdings entered: {money(invested, { ccy: p.baseCurrency })} of {money(p.totalSize, { ccy: p.baseCurrency })}.</p>
        </Card>
      </div>

      <Card className="mt-4" title="Investment policy (IPS) limits" aside="left blank = not set">
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <label className="flex items-center justify-between gap-2">
            <span>
              Maximum exposure to one company
              <span className="block text-xs text-muted">Direct holdings plus ETF look-through</span>
            </span>
            <NumInput ariaLabel="Maximum single-company exposure" pct value={p.limits.maxPositionPct} onChange={(v) => set({ limits: { ...p.limits, maxPositionPct: v } })} placeholder="not set" />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span>
              Maximum exposure to one sector or theme
              <span className="block text-xs text-muted">Uses the sector/theme labels on holdings</span>
            </span>
            <NumInput ariaLabel="Maximum sector exposure" pct value={p.limits.maxSectorPct} onChange={(v) => set({ limits: { ...p.limits, maxSectorPct: v } })} placeholder="not set" />
          </label>
        </div>
        <label className="block mt-4 text-sm">
          Other policy rules
          <textarea
            className="field-input w-full mt-1 px-2 py-1.5 text-sm"
            rows={3}
            placeholder="e.g. no leverage; no single Asymmetric position above 1%; review any position that doubles"
            value={p.limits.notes}
            onChange={(e) => set({ limits: { ...p.limits, notes: e.target.value } })}
            aria-label="Other policy rules"
          />
        </label>
        <p className="text-xs text-muted mt-2">Assessments check proposed sizes against these limits and show any breach as a material gap. They are working limits you can change at any time.</p>
      </Card>

      <Card className="mt-4" title="Holdings" aside={<button className="text-link" onClick={() => set({ holdings: [...p.holdings, blank()] })}>+ add holding</button>}>
        {p.holdings.length === 0 && <p className="text-sm text-muted">No holdings yet. Add direct shares, ETFs or cash as the portfolio is built.</p>}
        <div className="space-y-3">
          {p.holdings.map((h) => (
            <div key={h.id} className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center border-b border-rule/70 pb-3 text-sm">
              <input className="field-input px-2 py-1 col-span-2" placeholder="Name" value={h.name} onChange={(e) => setH(h.id, { name: e.target.value })} aria-label="Holding name" />
              <input className="field-input px-2 py-1 uppercase" placeholder="Ticker" value={h.ticker} onChange={(e) => setH(h.id, { ticker: e.target.value.toUpperCase() })} aria-label="Ticker" />
              <select className="field-input px-2 py-1" value={h.kind} onChange={(e) => setH(h.id, { kind: e.target.value as Holding['kind'] })} aria-label="Kind">
                <option value="direct">Direct share</option><option value="etf">ETF / fund</option><option value="cash">Cash</option><option value="other">Other</option>
              </select>
              <select className="field-input px-2 py-1" value={h.sleeve} onChange={(e) => setH(h.id, { sleeve: e.target.value as Holding['sleeve'] })} aria-label="Sleeve">
                <option value="core">Core</option><option value="active">Active</option><option value="asymmetric">Asymmetric</option><option value="cash">Cash</option>
              </select>
              <NumInput ariaLabel="Value" value={h.value} onChange={(v) => setH(h.id, { value: v ?? 0 })} width="w-full" suffix={p.baseCurrency} step={10000} />
              <input className="field-input px-2 py-1 col-span-2" placeholder="Sector / theme" value={h.sector} onChange={(e) => setH(h.id, { sector: e.target.value })} aria-label="Sector" />
              {h.kind === 'etf' ? (
                <input className="field-input px-2 py-1 col-span-2 sm:col-span-3" placeholder="Look-through weights, e.g. MSFT 6.8%, AAPL 6.1%" value={lt[h.id] ?? ''} onChange={(e) => setLt({ ...lt, [h.id]: e.target.value })} aria-label="ETF look-through weights" />
              ) : (
                <span className="col-span-2 sm:col-span-3" />
              )}
              <button className="text-xs text-muted justify-self-end" onClick={() => set({ holdings: p.holdings.filter((x) => x.id !== h.id) })}>remove</button>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-6 flex items-center gap-3">
        <button onClick={save} className="px-4 py-2 rounded bg-ink text-paper text-sm">Save settings</button>
        {msg && <span className="text-sm text-ink-2">{msg}</span>}
      </div>
    </div>
  );
}
