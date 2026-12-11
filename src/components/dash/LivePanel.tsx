// Live context beside the reading pages: where the money stands and what's coming up.

import Link from 'next/link';
import { Suspense } from 'react';
import { listAssessments } from '@/lib/server/assessments';
import { bookDashboard } from '@/lib/server/books';
import { day, money, Move, pctS, when } from './bits';

export function LivePanel() {
  return (
    <Suspense fallback={<div className="rounded-lg border border-rule bg-card p-5 text-sm text-muted">Loading live numbers…</div>}>
      <Live />
    </Suspense>
  );
}

async function Live() {
  const [book, assessments] = await Promise.all([bookDashboard(), listAssessments()]);
  const usd = (n: number | null | undefined) => money(n, book.currency);
  const next = book.holdings.filter((h) => h.earnings).sort((a, b) => a.earnings!.date.localeCompare(b.earnings!.date)).slice(0, 4);
  const start = book.perf.find((p) => p.id === 'start');
  const recent = assessments.slice(0, 4);
  return (
    <div className="space-y-4">
      <Link href="/portfolio" className="block rounded-lg border border-rule bg-card p-5 hover:border-rule-strong">
        <div className="text-xs text-muted">Portfolio</div>
        <div className="font-serif text-3xl text-ink num mt-1">{usd(book.summary.value)}</div>
        <div className="text-sm mt-1">
          <Move v={book.summary.dayChange}>{usd(book.summary.dayChange)} today</Move>
          <span className="text-muted"> · </span>
          <Move v={start?.portfolio}>{pctS(start?.portfolio)}</Move> <span className="text-muted">since first trade (S&amp;P {pctS(start?.sp500)})</span>
        </div>
      </Link>
      <div className="rounded-lg border border-rule bg-card p-5">
        <div className="text-xs text-muted mb-2">Next results</div>
        <ul className="space-y-2 text-sm">
          {next.map((h) => (
            <li key={h.ticker} className="flex justify-between gap-2">
              <Link href={`/companies/${encodeURIComponent(h.ticker)}`} className="text-ink hover:underline underline-offset-4">{h.name}</Link>
              <span className="text-muted whitespace-nowrap">
                {day(h.earnings!.date)} · {when(h.earnings!.date)}
              </span>
            </li>
          ))}
        </ul>
        <Link href="/portfolio" className="text-xs text-link block mt-3">Full calendar →</Link>
      </div>
      <div className="rounded-lg border border-rule bg-card p-5">
        <div className="text-xs text-muted mb-2">Latest assessments</div>
        {recent.length ? (
          <ul className="space-y-2 text-sm">
            {recent.map((a) => (
              <li key={a.id} className="flex justify-between gap-2">
                <Link href={`/a/${a.id}`} className="text-ink hover:underline">{a.ticker}</Link>
                <span className="text-muted capitalize">{a.last_decision ?? 'in progress'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">None yet.</p>
        )}
      </div>
    </div>
  );
}
