'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import type { CalendarRow } from '@/lib/server/calendar';
import type { Watchlist } from '@/lib/server/companies';

export interface Ours {
  [ticker: string]: { kinds: string[]; labels: string[]; watchlists: string[] };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
const cap = (n: number | null) => (n === null ? '-' : n >= 1e12 ? `$${(n / 1e12).toFixed(2)}tn` : n >= 1e9 ? `$${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)}bn` : `$${(n / 1e6).toFixed(0)}m`);
const eps = (n: number | null) => (n === null ? '-' : `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(2)}`);

const SIZES = [
  { id: 0, label: 'All sizes' },
  { id: 10e9, label: '$10bn+' },
  { id: 50e9, label: '$50bn+' },
];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`px-3 py-1 rounded-full text-xs border ${on ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`}>
      {children}
    </button>
  );
}

export function EarningsCalendar({
  monday, prev, next, thisWeek, days, rows, ours, watchlists, errors,
}: {
  monday: string; prev: string; next: string; thisWeek: string; days: string[]; rows: CalendarRow[]; ours: Ours; watchlists: Watchlist[]; errors: string[];
}) {
  const [scope, setScope] = useState<string>('all');
  const [size, setSize] = useState<number>(10e9);
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const qy = query.trim().toLowerCase();
    return rows.filter((r) => {
      const o = ours[r.ticker];
      if (scope === 'ours' && !o) return false;
      if (['held', 'assessed'].includes(scope) && !o?.kinds.includes(scope)) return false;
      if (scope.startsWith('wl:') && !o?.watchlists.includes(scope.slice(3))) return false;
      // Size filter applies to the whole market, never hides our own companies.
      if (scope === 'all' && !o && size && (r.marketCap ?? 0) < size) return false;
      return !qy || r.ticker.toLowerCase().includes(qy) || r.name.toLowerCase().includes(qy);
    });
  }, [rows, ours, scope, size, query]);

  const byDay = days.map((d) => ({ d, items: shown.filter((r) => r.date === d).sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0)) }));
  const oursThisWeek = rows.filter((r) => ours[r.ticker]).length;

  return (
    <div className="bg-card border border-rule rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 text-sm">
          <Link href={`/companies?tab=calendar&week=${prev}`} className="px-2 py-1 rounded border border-rule text-ink-2 hover:text-ink">←</Link>
          <span className="text-ink font-medium px-1">Week of {dayLabel(monday)}</span>
          <Link href={`/companies?tab=calendar&week=${next}`} className="px-2 py-1 rounded border border-rule text-ink-2 hover:text-ink">→</Link>
          {monday !== thisWeek && <Link href="/companies?tab=calendar" className="text-xs text-link ml-2">This week</Link>}
        </div>
        <span className="text-xs text-muted">{oursThisWeek ? `${oursThisWeek} of ours report this week` : 'None of ours report this week'}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input className="field-input px-3 py-1.5 text-sm w-56" placeholder="Search name or ticker" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search" />
        <span className="w-px h-5 bg-rule mx-1" aria-hidden />
        <Chip on={scope === 'all'} onClick={() => setScope('all')}>All companies</Chip>
        <Chip on={scope === 'ours'} onClick={() => setScope('ours')}>Ours</Chip>
        <Chip on={scope === 'held'} onClick={() => setScope('held')}>Held</Chip>
        <Chip on={scope === 'assessed'} onClick={() => setScope('assessed')}>Assessed</Chip>
        {watchlists.map((w) => (
          <Chip key={w.id} on={scope === `wl:${w.id}`} onClick={() => setScope(`wl:${w.id}`)}>{w.name}</Chip>
        ))}
        {scope === 'all' && (
          <>
            <span className="w-px h-5 bg-rule mx-1" aria-hidden />
            {SIZES.map((s) => (
              <Chip key={s.id} on={size === s.id} onClick={() => setSize(s.id)}>{s.label}</Chip>
            ))}
          </>
        )}
      </div>

      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-sm min-w-[860px]">
          <thead className="text-xs text-muted border-b border-rule">
            <tr>
              <th className="pl-5 px-3 py-2 text-left font-medium">Company</th>
              <th className="px-3 py-2 text-left font-medium">Ours</th>
              <th className="px-3 py-2 text-left font-medium">When</th>
              <th className="px-3 py-2 text-right font-medium">Market cap</th>
              <th className="px-3 py-2 text-right font-medium" title="Consensus earnings per share forecast">EPS forecast</th>
              <th className="px-3 py-2 text-right font-medium">Analysts</th>
              <th className="pr-5 px-3 py-2 text-right font-medium">EPS a year ago</th>
            </tr>
          </thead>
          <tbody>
            {byDay.map(({ d, items }) => (
              <Fragment key={d}>
                <tr className="bg-paper">
                  <td colSpan={7} className="pl-5 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-ink-2">
                    {dayLabel(d)} <span className="font-normal normal-case tracking-normal text-muted">· {items.length}</span>
                  </td>
                </tr>
                {items.map((r) => {
                  const o = ours[r.ticker];
                  return (
                    <tr key={`${d}:${r.ticker}`} className={`border-t border-rule ${o ? 'bg-[color-mix(in_oklab,var(--accent)_7%,transparent)]' : ''}`}>
                      <td className="pl-5 px-3 py-2">
                        <Link href={`/companies/${encodeURIComponent(r.ticker)}`} className={`hover:underline underline-offset-4 ${o ? 'text-ink font-medium' : 'text-ink'}`}>{r.name}</Link> <span className="text-xs text-muted">{r.ticker}</span>
                      </td>
                      <td className="px-3 py-2 text-xs text-ink-2">{o ? o.labels.join(' · ') : ''}</td>
                      <td className="px-3 py-2 text-ink-2 whitespace-nowrap">{r.time ?? '-'}</td>
                      <td className="px-3 py-2 text-right num text-ink-2">{cap(r.marketCap)}</td>
                      <td className="px-3 py-2 text-right num">{eps(r.epsForecast)}</td>
                      <td className="px-3 py-2 text-right num text-ink-2">{r.estimates ?? '-'}</td>
                      <td className="pr-5 px-3 py-2 text-right num text-ink-2">{eps(r.lastYearEps)}</td>
                    </tr>
                  );
                })}
                {!items.length && (
                  <tr className="border-t border-rule">
                    <td colSpan={7} className="pl-5 px-3 py-2 text-xs text-muted">Nothing that matches.</td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted mt-3">
        All US-listed companies expected to report, from Nasdaq.com. Dates not yet confirmed by the company can move. Holdings listed only outside the US (e.g. Galderma) aren’t covered; their dates are on the Companies tab.
        {errors.length > 0 && <span className="text-caution"> Some days could not be loaded: {errors.join('; ')}.</span>}
      </p>
    </div>
  );
}
