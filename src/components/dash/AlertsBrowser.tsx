'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { ALERT_LABEL, type AlertKind } from '@/lib/books/attention';
import type { AlertRecord } from '@/lib/server/alerts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Hand-formatted (UTC) so server and browser render the same text.
const stamp = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}, ${iso.slice(11, 16)} UTC`;
const date = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const DOT: Record<AlertKind, string> = { review: 'bg-bad', flag: 'bg-caution', upcoming: 'bg-[var(--series-1)]', data: 'bg-rule-strong' };
const BOOK: Record<string, string> = { main: 'Portfolio' };
const BOOKS = ['main'];
const KIND_ORDER: Record<AlertKind, number> = { review: 0, flag: 1, upcoming: 2, data: 3 };

type SortKey = 'newest' | 'title' | 'kind' | 'book' | 'status';

function Th({ k, children, className = '', sort, setSort }: { k: SortKey; children: React.ReactNode; className?: string; sort: SortKey; setSort: (k: SortKey) => void }) {
  return (
    <th className={`px-3 py-2 text-left font-medium whitespace-nowrap ${className}`}>
      <button className={`hover:text-ink ${sort === k ? 'text-ink underline underline-offset-4' : ''}`} onClick={() => setSort(k)}>
        {children}
      </button>
    </th>
  );
}

const STATUS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'past', label: 'Past' },
] as const;

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`px-3 py-1 rounded-full text-xs border ${on ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`}>
      {children}
    </button>
  );
}

export function AlertsBrowser({ alerts }: { alerts: AlertRecord[] }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<(typeof STATUS)[number]['id']>('all');
  const [kind, setKind] = useState<AlertKind | 'all'>('all');
  const [book, setBook] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('status');

  const books = useMemo(() => [...new Set([...BOOKS, ...alerts.map((a) => a.book)])], [alerts]);
  const shown = useMemo(() => {
    const qy = query.trim().toLowerCase();
    const r = alerts.filter(
      (a) =>
        (status === 'all' || (status === 'active') === !a.resolved_at) &&
        (kind === 'all' || a.kind === kind) &&
        (book === 'all' || a.book === book) &&
        (!qy || `${a.title} ${a.body} ${a.detail.join(' ')} ${BOOK[a.book] ?? a.book}`.toLowerCase().includes(qy)),
    );
    const by: Record<SortKey, (a: AlertRecord) => string | number> = {
      newest: (a) => -Date.parse(a.first_seen),
      title: (a) => a.title.toLowerCase(),
      kind: (a) => KIND_ORDER[a.kind],
      book: (a) => BOOK[a.book] ?? a.book,
      status: (a) => (a.resolved_at ? 1 : 0),
    };
    // Ties fall back to the most recently seen first.
    return [...r].sort((a, b) => {
      const x = by[sort](a);
      const y = by[sort](b);
      return x < y ? -1 : x > y ? 1 : Date.parse(b.last_seen) - Date.parse(a.last_seen);
    });
  }, [alerts, query, status, kind, book, sort]);
  const activeCount = alerts.filter((a) => !a.resolved_at).length;

  return (
    <div className="bg-card border border-rule rounded-lg p-5">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <input className="field-input px-3 py-1.5 text-sm w-64" placeholder="Search alerts" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search alerts" />
        <span className="w-px h-5 bg-rule mx-1" aria-hidden />
        {STATUS.map((s) => (
          <Chip key={s.id} on={status === s.id} onClick={() => setStatus(s.id)}>
            {s.label}
            {s.id === 'active' ? ` (${activeCount})` : ''}
          </Chip>
        ))}
        <span className="w-px h-5 bg-rule mx-1" aria-hidden />
        <Chip on={kind === 'all'} onClick={() => setKind('all')}>All types</Chip>
        {(Object.keys(ALERT_LABEL) as AlertKind[]).map((k) => (
          <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
            {ALERT_LABEL[k]}
          </Chip>
        ))}
        <span className="w-px h-5 bg-rule mx-1" aria-hidden />
        <Chip on={book === 'all'} onClick={() => setBook('all')}>All portfolios</Chip>
        {books.map((b) => (
          <Chip key={b} on={book === b} onClick={() => setBook(b)}>
            {BOOK[b] ?? b}
          </Chip>
        ))}
      </div>

      {shown.length ? (
        <div className="overflow-x-auto -mx-5">
          <table className="w-full text-sm min-w-[720px]">
            <thead className="text-xs text-muted border-b border-rule">
              <tr>
                <Th k="title" sort={sort} setSort={setSort} className="pl-5">Alert</Th>
                <Th k="kind" sort={sort} setSort={setSort}>Type</Th>
                <Th k="book" sort={sort} setSort={setSort}>Portfolio</Th>
                <Th k="newest" sort={sort} setSort={setSort}>First seen</Th>
                <Th k="status" sort={sort} setSort={setSort} className="pr-5">Status</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((a) => {
                const isOpen = open === a.key;
                return (
                  <Fragment key={a.key}>
                    <tr className={`border-t border-rule cursor-pointer hover:bg-paper ${isOpen ? 'bg-paper' : ''}`} onClick={() => setOpen(isOpen ? null : a.key)} aria-expanded={isOpen}>
                      <td className="pl-5 px-3 py-2.5 text-ink">
                        <span className="text-muted mr-2 inline-block w-3">{isOpen ? '−' : '+'}</span>
                        {a.title}
                      </td>
                      <td className="px-3 py-2.5 text-ink-2 whitespace-nowrap">
                        <span className={`inline-block w-2 h-2 rounded-full mr-2 ${DOT[a.kind]}`} aria-hidden />
                        {ALERT_LABEL[a.kind]}
                      </td>
                      <td className="px-3 py-2.5 text-ink-2">{BOOK[a.book] ?? a.book}</td>
                      <td className="px-3 py-2.5 text-ink-2 whitespace-nowrap">{date(a.first_seen)}</td>
                      <td className="pr-5 px-3 py-2.5 whitespace-nowrap">{a.resolved_at ? <span className="text-muted">Cleared {date(a.resolved_at)}</span> : <span className="text-ink font-medium">Active</span>}</td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-paper">
                        <td colSpan={5} className="px-5 pb-4 pt-1">
                          <div className="pl-5 max-w-3xl space-y-2">
                            <p className="text-ink-2 leading-relaxed">{a.body}</p>
                            {a.detail.length > 0 && (
                              <ul className="list-disc pl-5 text-ink-2 space-y-1">
                                {a.detail.map((d) => (
                                  <li key={d}>{d}</li>
                                ))}
                              </ul>
                            )}
                            <p className="text-xs text-muted">
                              First seen {stamp(a.first_seen)}. {a.resolved_at ? `Cleared ${stamp(a.resolved_at)}.` : `Last checked ${stamp(a.last_seen)}.`}
                            </p>
                            {a.href && (
                              <Link href={a.href} className="text-xs text-link inline-block">
                                Go to it →
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted">{alerts.length ? 'No alerts match.' : 'No alerts recorded yet.'}</p>
      )}
    </div>
  );
}
