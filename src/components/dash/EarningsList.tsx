import Link from 'next/link';
// Upcoming results: the earnings gameplan, live. Each row says what to look at and what we do.

import { day, daysUntil, Pill, when } from './bits';

export interface EarningsItem {
  ticker: string;
  name: string;
  date: string;
  confirmed: boolean;
  time: string | null;
  where: string; // "Core", "Opportunistic", "Watchlist"
  watch?: string;
  plan?: string;
}

export function EarningsList({ items, compact = false, empty = 'No results due.' }: { items: EarningsItem[]; compact?: boolean; empty?: string }) {
  if (!items.length) return <p className="text-sm text-muted">{empty}</p>;
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date) || a.ticker.localeCompare(b.ticker));
  return (
    <ol className="divide-y divide-rule">
      {sorted.map((e) => {
        const soon = daysUntil(e.date) <= 7;
        return (
          <li key={`${e.ticker}-${e.where}`} className={`py-3 grid gap-x-4 gap-y-1 ${compact ? 'grid-cols-[5.5rem_1fr]' : 'grid-cols-[6.5rem_1fr] lg:grid-cols-[6.5rem_18rem_1fr_1fr]'}`}>
            <div>
              <div className={`text-sm font-medium ${soon ? 'text-accent' : 'text-ink'}`}>{day(e.date, { weekday: true })}</div>
              <div className="text-[11px] text-muted">{when(e.date)}</div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Link href={`/companies/${encodeURIComponent(e.ticker)}`} className="font-medium text-ink hover:underline underline-offset-4">{e.name}</Link>
                <span className="text-xs text-muted">{e.ticker}</span>
              </div>
              <div className="flex gap-1.5 flex-wrap mt-1">
                <Pill tone={e.confirmed ? 'good' : 'plain'} title={e.confirmed ? 'Announced by the company.' : 'Estimated from past reporting dates; may shift.'}>
                  {e.confirmed ? 'confirmed' : 'estimated'}
                </Pill>
                {e.time && <Pill>{e.time === 'before open' ? 'pre-market' : 'after close'}</Pill>}
                <Pill>{e.where}</Pill>
              </div>
            </div>
            {!compact && (
              <>
                <div className="text-sm text-ink-2 col-start-2 lg:col-start-auto">
                  {e.watch && (
                    <>
                      <span className="text-muted text-xs block">Key data</span>
                      {e.watch}
                    </>
                  )}
                </div>
                <div className="text-sm text-ink col-start-2 lg:col-start-auto">
                  {e.plan && (
                    <>
                      <span className="text-muted text-xs block">Action</span>
                      {e.plan}
                    </>
                  )}
                </div>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
