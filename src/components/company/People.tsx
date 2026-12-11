'use client';

// Ownership, insider trading and leadership on a company page. Loaded after the page,
// since they come from Nasdaq.com and the annual report rather than the core figures.

import { useEffect, useMemo, useState } from 'react';
import type { InsiderTrade, Leader, Leadership, Ownership } from '@/lib/people';
import { monthlyTrades } from '@/lib/people';

const big = (n: number) => {
  const a = Math.abs(n);
  return `${n < 0 ? '−' : ''}$${a >= 1e9 ? `${(a / 1e9).toFixed(1)}bn` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}m` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : a.toFixed(0)}`;
};
const shares = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}bn` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : n.toLocaleString('en-US'));
const pct = (n: number | null, dp = 1) => (n === null ? '-' : `${(n * 100).toFixed(n < 0.01 && n > 0 ? 2 : dp)}%`);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });

// One request per URL, shared by the panels that use it.
const inflight = new Map<string, Promise<unknown>>();
function load(url: string) {
  if (!inflight.has(url)) {
    const p = fetch(url).then(async (r) => {
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.error ?? `Couldn't load (error ${r.status}).`);
      return j;
    });
    p.catch(() => inflight.delete(url));
    inflight.set(url, p);
    setTimeout(() => inflight.delete(url), 60_000);
  }
  return inflight.get(url)!;
}

function useJson<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    load(url)
      .then((j) => live && setData(j as T))
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [url]);
  return { data, err };
}

// ------------------------------------------------------------------ ownership

export function OwnershipPanel({ ticker }: { ticker: string }) {
  const { data, err } = useJson<Ownership>(`/api/companies/${encodeURIComponent(ticker)}/people?part=ownership`);
  if (err) return <p className="text-sm text-bad">{err}</p>;
  if (!data) return <p className="text-sm text-muted animate-pulse">Loading shareholders from Nasdaq.com…</p>;
  if (data.error) return <p className="text-sm text-muted">{data.error}</p>;
  const inst = data.institutionsPct ?? 0;
  const ins = Math.min(data.insidersPct ?? 0, Math.max(0, 1 - inst));
  const rest = Math.max(0, 1 - inst - ins);
  const parts = [
    { label: 'Institutions', v: inst, colour: 'var(--series-1)' },
    { label: 'Insiders who filed recently', v: ins, colour: 'var(--series-4)' },
    { label: 'Public and others', v: rest, colour: 'var(--rule-strong)' },
  ];
  return (
    <div className="space-y-6">
      <div>
        <div className="flex h-5 rounded overflow-hidden" role="img" aria-label={parts.map((p) => `${p.label} ${pct(p.v)}`).join(', ')}>
          {parts.map((p) => p.v > 0 && <div key={p.label} style={{ width: `${p.v * 100}%`, background: p.colour }} />)}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-sm">
          {parts.map((p) => (
            <li key={p.label} className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: p.colour }} />
              <span className="text-ink-2">{p.label}</span> <span className="num text-ink">{pct(p.v)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted mt-2">
          {data.sharesOutstanding ? `${shares(data.sharesOutstanding)} shares. ` : ''}
          {data.institutionCount ? `${data.institutionCount.toLocaleString('en-US')} institutions hold shares` : ''}
          {data.activity ? `; at the last quarterly filings ${data.activity.increased} added, ${data.activity.decreased} cut, ${data.activity.opened} bought in and ${data.activity.closed} sold out.` : '.'}
        </p>
      </div>

      {data.top.length > 0 && (
        <div>
          <h3 className="text-xs font-medium uppercase tracking-wide text-ink-2 mb-2">Largest shareholders</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[520px]">
              <thead className="text-xs text-muted">
                <tr className="border-b border-rule">
                  <th className="text-left font-medium py-1.5">Holder</th>
                  <th className="text-left font-medium py-1.5">Type</th>
                  <th className="text-right font-medium py-1.5">Shares</th>
                  <th className="text-right font-medium py-1.5">Of company</th>
                  <th className="text-right font-medium py-1.5">Last change</th>
                </tr>
              </thead>
              <tbody>
                {data.top.map((h) => (
                  <tr key={`${h.kind}:${h.name}`} className="border-b border-rule last:border-0">
                    <td className="py-1.5 text-ink">{h.name}</td>
                    <td className="py-1.5 text-ink-2">{h.kind === 'insider' ? 'Insider' : 'Institution'}</td>
                    <td className="py-1.5 text-right num">{shares(h.shares)}</td>
                    <td className="py-1.5 text-right num">{pct(h.pct, 2)}</td>
                    <td className={`py-1.5 text-right num ${h.change ? (h.change > 0 ? 'text-good' : 'text-bad') : 'text-muted'}`}>
                      {h.change ? `${h.change > 0 ? '+' : '−'}${shares(Math.abs(h.change))}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted mt-2">
            Institutions from their quarterly 13F filings{data.asOf ? ` (to ${day(data.asOf)})` : ''}; insiders from their latest Form 4, for those who filed in the last two years. Via Nasdaq.com.
          </p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ insiders

export function InsidersPanel({ ticker }: { ticker: string }) {
  const { data, err } = useJson<Ownership>(`/api/companies/${encodeURIComponent(ticker)}/people?part=ownership`);
  const [all, setAll] = useState(false);
  const [more, setMore] = useState(false);
  const months = useMemo(() => (data ? monthlyTrades(data.trades, 24) : []), [data]);
  if (err) return <p className="text-sm text-bad">{err}</p>;
  if (!data) return <p className="text-sm text-muted animate-pulse">Loading insider trades…</p>;
  const open = data.trades.filter((t) => t.kind !== 'other');
  const shown = (all ? data.trades : open).slice(0, more ? 200 : 12);
  const bought = open.filter((t) => t.kind === 'buy' && t.date >= yearAgo()).reduce((a, t) => a + (t.value ?? 0), 0);
  const sold = open.filter((t) => t.kind === 'sell' && t.date >= yearAgo()).reduce((a, t) => a + (t.value ?? 0), 0);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm">
        <p>
          <span className="text-muted">Bought, last 12 months </span>
          <span className="num text-good">{big(bought)}</span>
        </p>
        <p>
          <span className="text-muted">Sold, last 12 months </span>
          <span className="num text-bad">{big(sold)}</span>
        </p>
      </div>
      <TradeChart months={months} />
      <div>
        <div className="flex items-center gap-3 mb-2">
          <h3 className="text-xs font-medium uppercase tracking-wide text-ink-2">Trades</h3>
          <label className="ml-auto text-xs text-muted flex items-center gap-1.5">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include share awards and tax sales
          </label>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-muted">No {all ? '' : 'open-market '}insider trades in the last two years.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[620px]">
              <thead className="text-xs text-muted">
                <tr className="border-b border-rule">
                  <th className="text-left font-medium py-1.5">Date</th>
                  <th className="text-left font-medium py-1.5">Insider</th>
                  <th className="text-left font-medium py-1.5">Trade</th>
                  <th className="text-right font-medium py-1.5">Shares</th>
                  <th className="text-right font-medium py-1.5">Price</th>
                  <th className="text-right font-medium py-1.5">Value</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t, i) => (
                  <Row key={i} t={t} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(all ? data.trades : open).length > 12 && (
          <button onClick={() => setMore(!more)} className="text-xs text-link mt-2">{more ? 'Show fewer' : `Show all ${(all ? data.trades : open).length}`}</button>
        )}
        <p className="text-xs text-muted mt-2">From insiders&apos; Form 4 filings with the SEC, via Nasdaq.com. Automatic sales are pre-arranged trading plans.</p>
      </div>
    </div>
  );
}

const yearAgo = () => new Date(Date.now() - 365 * 86_400_000).toISOString().slice(0, 10);

function Row({ t }: { t: InsiderTrade }) {
  return (
    <tr className="border-b border-rule last:border-0">
      <td className="py-1.5 num text-ink-2 whitespace-nowrap">{day(t.date)}</td>
      <td className="py-1.5">
        <span className="text-ink">{t.name}</span> <span className="text-xs text-muted">{t.relation}</span>
      </td>
      <td className={`py-1.5 ${t.kind === 'buy' ? 'text-good' : t.kind === 'sell' ? 'text-bad' : 'text-muted'}`}>{t.type}</td>
      <td className="py-1.5 text-right num">{shares(t.shares)}</td>
      <td className="py-1.5 text-right num">{t.price ? `$${t.price.toFixed(2)}` : '-'}</td>
      <td className="py-1.5 text-right num">{t.value ? big(t.value) : '-'}</td>
    </tr>
  );
}

function TradeChart({ months }: { months: ReturnType<typeof monthlyTrades> }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...months.map((m) => Math.max(m.bought, m.sold)));
  const H = 70; // half height
  const w = 100 / months.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 100 ${H * 2 + 2}`} preserveAspectRatio="none" className="w-full h-40" role="img" aria-label="Insider buying (up) and selling (down) by month, last two years" onMouseLeave={() => setHover(null)}>
        <line x1={0} x2={100} y1={H + 1} y2={H + 1} stroke="var(--rule-strong)" strokeWidth={0.4} vectorEffect="non-scaling-stroke" />
        {months.map((m, i) => {
          const b = (m.bought / max) * (H - 2);
          const s = (m.sold / max) * (H - 2);
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)}>
              <rect x={i * w} y={0} width={w} height={H * 2 + 2} fill={hover === i ? 'var(--rule)' : 'transparent'} />
              {m.bought > 0 && <rect x={i * w + w * 0.15} y={H + 1 - Math.max(b, 1)} width={w * 0.7} height={Math.max(b, 1)} fill="var(--good)" />}
              {m.sold > 0 && <rect x={i * w + w * 0.15} y={H + 1} width={w * 0.7} height={Math.max(s, 1)} fill="var(--bad)" />}
            </g>
          );
        })}
      </svg>
      <div className="flex justify-between text-[11px] text-muted mt-1">
        <span>{monthLabel(months[0]?.month)}</span>
        <span>Bought ▲ · Sold ▼</span>
        <span>{monthLabel(months.at(-1)?.month)}</span>
      </div>
      {hover !== null && (
        <div className="pointer-events-none absolute top-0 rounded-md border border-rule-strong bg-card px-3 py-2 text-xs shadow-xl" style={{ left: `min(${(hover / months.length) * 100}%, calc(100% - 11rem))` }}>
          <p className="text-ink font-medium mb-0.5">{monthLabel(months[hover].month)}</p>
          <p className="num text-good">Bought {big(months[hover].bought)} ({months[hover].buys})</p>
          <p className="num text-bad">Sold {big(months[hover].sold)} ({months[hover].sells})</p>
        </div>
      )}
    </div>
  );
}
const monthLabel = (m?: string) => (m ? new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

// ------------------------------------------------------------------ leadership

export function LeadershipPanel({ ticker }: { ticker: string }) {
  const { data, err } = useJson<Leadership>(`/api/companies/${encodeURIComponent(ticker)}/people?part=leadership`);
  if (err) return <p className="text-sm text-bad">{err}</p>;
  if (!data) return <p className="text-sm text-muted animate-pulse">Reading the leadership from the annual report. The first time takes about 20 seconds…</p>;
  if (!data.executives.length && !data.board.length) return <p className="text-sm text-muted">{data.note ?? 'No leadership found.'}</p>;
  const ceo = data.executives.find((e) => /chief executive|\bceo\b/i.test(e.title)) ?? data.board.find((b) => /chief executive|\bceo\b/i.test(b.title));
  const chair = data.board.find((b) => /chair/i.test(b.title));
  return (
    <div className="space-y-6">
      {(ceo || chair) && (
        <div className="grid sm:grid-cols-2 gap-3">
          {ceo && <Card role="Chief executive" p={ceo} />}
          {chair && chair.name !== ceo?.name && <Card role="Chair" p={chair} />}
        </div>
      )}
      <div className="grid xl:grid-cols-2 gap-x-8 gap-y-6">
        {data.executives.length > 0 && <People title="Management" rows={data.executives} withAge />}
        {data.board.length > 0 && <People title={`Board (${data.board.length})`} rows={data.board} />}
      </div>
      {data.source && (
        <p className="text-xs text-muted">
          From the{' '}
          <a href={data.source.url} target="_blank" rel="noreferrer" className="text-link">{data.source.label} ↗</a>, read by AI with every name checked against the filing. Shares held from each person&apos;s latest Form 4, where we can match the name.
        </p>
      )}
    </div>
  );
}

function Card({ role, p }: { role: string; p: Leader }) {
  return (
    <div className="border border-rule rounded-lg px-4 py-3 bg-paper">
      <p className="text-xs text-muted">{role}</p>
      <p className="font-serif text-xl text-ink">{p.name}</p>
      <p className="text-xs text-ink-2">{p.title}{p.age ? ` · age ${p.age}` : ''}{p.since ? ` · since ${p.since}` : ''}</p>
      {p.shares !== null && <p className="text-xs text-muted mt-1 num">Holds {shares(p.shares)} shares</p>}
    </div>
  );
}

function People({ title, rows, withAge = false }: { title: string; rows: Leader[]; withAge?: boolean }) {
  return (
    <div className="min-w-0">
      <h3 className="text-xs font-medium uppercase tracking-wide text-ink-2 mb-2">{title}</h3>
      <table className="w-full text-sm">
        <thead className="text-xs text-muted">
          <tr className="border-b border-rule">
            <th className="text-left font-medium py-1.5">Name</th>
            <th className="text-left font-medium py-1.5">Role</th>
            {withAge && <th className="text-right font-medium py-1.5">Age</th>}
            <th className="text-right font-medium py-1.5">Shares</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.name} className="border-b border-rule last:border-0 align-top">
              <td className="py-1.5 text-ink pr-3">{p.name}</td>
              <td className="py-1.5 text-ink-2 pr-3">{p.title}{p.since ? <span className="text-muted"> · since {p.since}</span> : null}</td>
              {withAge && <td className="py-1.5 text-right num">{p.age ?? '-'}</td>}
              <td className="py-1.5 text-right num">{p.shares !== null ? shares(p.shares) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
