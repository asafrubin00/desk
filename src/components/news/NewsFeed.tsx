'use client';

// The news feed as a compact table: newest first, grouped by day, tagged where a headline
// touches our books, with an on-request AI read that opens beneath the row.

import { useEffect, useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { TaggedItem } from '@/lib/news';
import { cameBack, recall, remember } from '@/lib/nav-memory';
import type { NewsAnalysis } from '@/lib/server/news';

type Item = TaggedItem & { analysed: boolean };
type Filter = 'all' | 'ours' | 'macro';

const LONDON = 'Europe/London';
const dayKey = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: LONDON });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: LONDON });
const longDay = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

// Desktop: time · source · headline · tags · analysis. Phones: stacked.
const GRID = 'lg:grid lg:grid-cols-[3.25rem_9.5rem_minmax(0,1fr)_minmax(0,21rem)_6rem] lg:gap-x-4 lg:items-center';

const VERDICT: Record<NewsAnalysis['verdict'], string> = {
  positive: 'text-good border-good/40',
  negative: 'text-bad border-bad/40',
  mixed: 'text-caution border-caution/40',
  'no material impact': 'text-muted border-rule-strong',
  unclear: 'text-muted border-rule-strong',
};
const EFFECT: Record<NewsAnalysis['positions'][number]['effect'], string> = {
  positive: 'text-good',
  negative: 'text-bad',
  mixed: 'text-caution',
  none: 'text-muted',
  unclear: 'text-muted',
};

export function NewsFeedView({ items, asOf, aiReady, sources }: { items: Item[]; asOf: string; aiReady: boolean; sources: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(() => (cameBack() ? recall<Filter>('news:filter') ?? 'all' : 'all'));
  useEffect(() => remember('news:filter', filter), [filter]);
  const [now, setNow] = useState<number | null>(null);
  const [pending, start] = useTransition();

  // Headlines refresh every ten minutes while the page is open and visible.
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 10 * 60_000);
    return () => clearInterval(t);
  }, [router]);

  const counts = useMemo(
    () => ({ all: items.length, ours: items.filter((i) => i.matches.length).length, macro: items.filter((i) => i.macro && !i.matches.length).length }),
    [items],
  );
  const shown = items.filter((i) => (filter === 'all' ? true : filter === 'ours' ? i.matches.length > 0 : i.macro && !i.matches.length));
  const groups = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of shown) m.set(dayKey(it.date), [...(m.get(dayKey(it.date)) ?? []), it]);
    return [...m];
  }, [shown]);
  const today = now ? dayKey(new Date(now).toISOString()) : '';
  const yesterday = now ? dayKey(new Date(now - 86_400_000).toISOString()) : '';
  const label = (k: string) => (k === today ? `Today · ${longDay(k)}` : k === yesterday ? `Yesterday · ${longDay(k)}` : longDay(k));

  return (
    <div>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 pb-4 border-b border-rule">
        <div className="min-w-0">
          <h1 className="font-serif text-3xl text-ink leading-none">News</h1>
          <p className="text-xs text-muted mt-1.5">{sources}</p>
        </div>
        <div className="flex flex-wrap gap-1 lg:ml-auto" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['ours', 'Our holdings'],
              ['macro', 'Markets & economy'],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={`px-2.5 py-1 rounded text-xs ${filter === id ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink'}`}
            >
              {text} <span className="text-muted num">{counts[id]}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <span suppressHydrationWarning>Updated {timeOf(asOf)}</span>
          <button onClick={() => start(() => router.refresh())} disabled={pending} className="text-link hover:text-ink disabled:opacity-50">
            {pending ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <div className={`hidden ${GRID} text-[11px] uppercase tracking-wide text-muted py-2 border-b border-rule`}>
        <span>Time</span>
        <span>Source</span>
        <span>Headline</span>
        <span>Our exposure</span>
        <span className="text-right">Analysis</span>
      </div>

      {!shown.length && <p className="text-sm text-muted py-10">Nothing in the last three days.</p>}

      {groups.map(([key, list]) => (
        <section key={key}>
          <h2 className="sticky top-14 z-10 bg-paper text-[11px] font-semibold uppercase tracking-wide text-ink-2 py-1.5 border-b border-rule">{label(key)}</h2>
          <ul>
            {list.map((it) => (
              <NewsRow key={it.id} it={it} aiReady={aiReady} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function NewsRow({ it, aiReady }: { it: Item; aiReady: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<NewsAnalysis | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const relevant = it.matches.length > 0 || it.macro;

  async function toggle() {
    if (open) return setOpen(false);
    setOpen(true);
    if (a || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/news/analyse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'The analysis could not be written.');
      setA(j);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tags = it.matches.map((m) => {
    const books = m.books.includes('Portfolio') ? m.books.filter((b) => b === 'Portfolio') : m.books;
    return { key: m.key, text: `${m.label} · ${books.join(', ')}`, href: m.key.startsWith('theme:') || m.tickers.length !== 1 ? null : `/companies/${encodeURIComponent(m.tickers[0])}` };
  });

  return (
    <li className={`border-b border-rule ${open ? 'bg-card' : 'hover:bg-card/60'}`}>
      <div className={`${GRID} py-2 lg:py-1.5 text-sm`}>
        <span className="hidden lg:block text-xs text-muted num" suppressHydrationWarning>{timeOf(it.date)}</span>
        <span className="hidden lg:block text-xs text-ink-2 truncate">{it.source}</span>
        {/* Phones: time and source above the headline. */}
        <span className="lg:hidden block text-[11px] text-muted mb-0.5" suppressHydrationWarning>
          {timeOf(it.date)} · {it.source}
        </span>
        <a href={it.url} target="_blank" rel="noreferrer" title={it.summary || it.title} className="block min-w-0 text-ink hover:text-link lg:truncate leading-snug">
          {it.title}
        </a>
        <span className="flex flex-wrap lg:flex-nowrap gap-1 mt-1 lg:mt-0 min-w-0 overflow-hidden">
          {tags.map((t) =>
            t.href ? (
              <Link key={t.key} href={t.href} title={t.text} className="shrink-0 max-w-full truncate rounded border border-accent-soft text-accent text-[11px] px-1.5 py-px hover:border-accent">
                {t.text}
              </Link>
            ) : (
              <span key={t.key} title={t.text} className="shrink-0 max-w-full truncate rounded border border-accent-soft text-accent text-[11px] px-1.5 py-px">
                {t.text}
              </span>
            ),
          )}
          {it.macro && !tags.length && <span className="shrink-0 rounded border border-rule-strong text-ink-2 text-[11px] px-1.5 py-px">Markets</span>}
        </span>
        <span className="block lg:text-right mt-1 lg:mt-0">
          {relevant && aiReady && (
            <button onClick={toggle} aria-expanded={open} className="text-xs text-ai hover:text-ink whitespace-nowrap">
              ✦ {open ? 'Close' : it.analysed || a ? 'Read' : 'Analyse'}
            </button>
          )}
        </span>
      </div>
      {open && (
        <div className="pb-3 lg:pl-[calc(3.25rem+9.5rem+2rem)] lg:pr-4">
          <div className="rounded border border-ai-rule bg-ai-bg px-3.5 py-2.5 text-sm max-w-4xl">
            {it.summary && <p className="text-xs text-ink-2 mb-2">{it.summary}</p>}
            {busy && <p className="text-muted animate-pulse">Reading the headline against our books…</p>}
            {err && <p className="text-bad">{err}</p>}
            {a && (
              <>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="text-[11px] uppercase tracking-wide text-ai font-semibold">AI read</span>
                  <span className={`text-[11px] rounded border px-1.5 py-px capitalize ${VERDICT[a.verdict]}`}>{a.verdict}</span>
                  {a.positions.map((p) => (
                    <Link key={p.ticker} href={`/companies/${encodeURIComponent(p.ticker)}`} className="text-[11px] rounded border border-rule-strong px-1.5 py-px hover:border-accent">
                      {p.name} <span className={EFFECT[p.effect]}>{p.effect}</span>
                    </Link>
                  ))}
                </div>
                <p className="text-ink leading-relaxed">{a.lines.join(' ')}</p>
                <p className="text-[11px] text-muted mt-1.5">Based on the headline and the outlet&apos;s summary only, not the full article. Not advice.</p>
              </>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
