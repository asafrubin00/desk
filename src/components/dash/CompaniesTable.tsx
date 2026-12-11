'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { CompanyRow, Watchlist } from '@/lib/server/companies';
import { SIGNAL_MARK, SIGNALS } from '@/lib/company-signals';
import { cameBack, recall, remember } from '@/lib/nav-memory';
import { analystUrl, day, Move, pctS, Pill, usd, when } from './bits';
import { SourceLink } from './SourceLink';
import { CompanySearch } from './CompanySearch';
import { RowMenu } from './RowMenu';
import { confirmDialog, copyText, toast } from '@/components/ui/Overlay';
import type { SymbolMatch } from '@/lib/server/symbols';

type SortKey = 'name' | 'exposure' | 'sector' | 'country' | 'mcap' | 'pe' | 'day' | 'month' | 'range' | 'upside' | 'earnings';
type Sort = { key: SortKey; dir: 1 | -1 };
/** Which way a column sorts on its first click: names A to Z, moves and size biggest first. */
const FIRST_DIR: Record<SortKey, 1 | -1> = { name: 1, exposure: 1, sector: 1, country: 1, mcap: -1, pe: 1, day: -1, month: -1, range: 1, upside: -1, earnings: 1 };
const EXPOSURE_ORDER: Record<string, number> = { held: 0, assessed: 2, added: 3, watch: 4 };

type FilterId = 'portfolio' | 'watchlist' | 'sector' | 'theme' | 'country' | 'mcap' | 'pe' | 'signal';
type Filters = Record<FilterId, string[]>;
const EMPTY: Filters = { portfolio: [], watchlist: [], sector: [], theme: [], country: [], mcap: [], pe: [], signal: [] };

const PORTFOLIO: Record<string, string> = { held: 'In the portfolio', assessed: 'Assessed', watch: 'On a watchlist', added: 'Added by hand' };

/** Market value bands, as commonly used. */
function capBand(c: CompanyRow): string {
  if (c.fund) return 'Fund';
  const m = c.marketCap;
  if (!m) return 'Unknown';
  return m >= 200e9 ? 'Mega (over $200bn)' : m >= 10e9 ? 'Large ($10bn to $200bn)' : m >= 2e9 ? 'Mid ($2bn to $10bn)' : 'Small (under $2bn)';
}
const CAP_ORDER = ['Mega (over $200bn)', 'Large ($10bn to $200bn)', 'Mid ($2bn to $10bn)', 'Small (under $2bn)', 'Fund', 'Unknown'];
function peBand(c: CompanyRow): string {
  if (c.fund) return 'Fund';
  const p = c.pe;
  if (p === null) return 'No P/E (loss-making or n/a)';
  return p < 15 ? 'Under 15' : p < 25 ? '15 to 25' : p < 40 ? '25 to 40' : 'Over 40';
}
const PE_ORDER = ['Under 15', '15 to 25', '25 to 40', 'Over 40', 'No P/E (loss-making or n/a)', 'Fund'];

const valuesOf = (c: CompanyRow, id: FilterId): string[] => {
  switch (id) {
    case 'portfolio': return [...new Set(c.tags.map((t) => t.kind))];
    case 'watchlist': return c.watchlists;
    case 'sector': return [c.sector ?? 'Unknown'];
    case 'theme': return c.themes;
    case 'country': return [c.fund ? 'Fund' : c.country ?? 'Unknown'];
    case 'mcap': return [capBand(c)];
    case 'pe': return [peBand(c)];
    case 'signal': return c.signals;
  }
};

const bigUsd = (n: number | null) => (n === null ? '-' : n >= 1e12 ? `$${(n / 1e12).toFixed(2)}tn` : n >= 1e9 ? `$${(n / 1e9).toFixed(n >= 100e9 ? 0 : 1)}bn` : `$${(n / 1e6).toFixed(0)}m`);

export function CompaniesTable({ rows, watchlists }: { rows: CompanyRow[]; watchlists: Watchlist[] }) {
  const router = useRouter();
  const params = useSearchParams();
  // Coming back (browser back/forward) restores the view as it was left.
  const [saved] = useState(() => (cameBack() ? recall<{ query: string; filters: Filters; sort: Sort; open: string | null }>('companies:view') : null));
  const [query, setQuery] = useState(saved?.query ?? params.get('q') ?? '');
  const [filters, setFilters] = useState<Filters>(saved?.filters ? { ...EMPTY, ...saved.filters } : params.get('list') ? { ...EMPTY, watchlist: [params.get('list')!] } : EMPTY);
  const [sort, setSortState] = useState<Sort>(saved?.sort && typeof saved.sort === 'object' ? saved.sort : { key: 'name', dir: 1 });
  const setSort = (key: SortKey) => setSortState((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: FIRST_DIR[key] }));
  const [open, setOpen] = useState<string | null>(saved ? saved.open : params.get('q')?.toUpperCase() ?? null);
  useEffect(() => remember('companies:view', { query, filters, sort, open }), [query, filters, sort, open]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [menu, setMenu] = useState<{ row: CompanyRow; x: number; y: number } | null>(null);
  const [bulkLists, setBulkLists] = useState(false);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const pick = (t: string) => setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]));
  useEffect(() => {
    if (!selecting) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[role=alertdialog],[role=menu]') && endSelect();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);
  const endSelect = () => {
    setSelecting(false);
    setPicked([]);
    setBulkLists(false);
  };

  const known = useMemo(() => new Set(rows.map((r) => r.ticker.toUpperCase())), [rows]);
  const listName = useMemo(() => new Map(watchlists.map((w) => [w.id, w.name])), [watchlists]);
  const labelOf = (id: FilterId, v: string) => (id === 'portfolio' ? PORTFOLIO[v] ?? v : id === 'watchlist' ? listName.get(v) ?? v : v);

  const matches = (c: CompanyRow, except?: FilterId) =>
    (Object.keys(filters) as FilterId[]).every((id) => id === except || !filters[id].length || valuesOf(c, id).some((v) => filters[id].includes(v)));

  const searched = useMemo(() => {
    const qy = query.trim().toLowerCase();
    return rows.filter((c) => !qy || c.ticker.toLowerCase().includes(qy) || c.name.toLowerCase().includes(qy));
  }, [rows, query]);

  /** Options for one filter, counted against the other filters (so counts show what you'd get). */
  const optionsFor = (id: FilterId): { value: string; label: string; count: number }[] => {
    const counts = new Map<string, number>();
    for (const c of searched) if (matches(c, id)) for (const v of valuesOf(c, id)) counts.set(v, (counts.get(v) ?? 0) + 1);
    let values = [...new Set([...searched.flatMap((c) => valuesOf(c, id)), ...filters[id]])];
    if (id === 'watchlist') values = watchlists.map((w) => w.id);
    if (id === 'portfolio') values = Object.keys(PORTFOLIO);
    if (id === 'signal') values = Object.values(SIGNALS);
    const order = id === 'mcap' ? CAP_ORDER : id === 'pe' ? PE_ORDER : null;
    values.sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : id === 'watchlist' || id === 'portfolio' || id === 'signal' ? 0 : labelOf(id, a).localeCompare(labelOf(id, b))));
    return values.map((v) => ({ value: v, label: labelOf(id, v), count: counts.get(v) ?? 0 }));
  };

  const shown = useMemo(() => {
    const r = searched.filter((c) => matches(c) && !removed.has(c.ticker));
    // Each column's value, or null when unknown (always sorted last).
    const by: Record<SortKey, (c: CompanyRow) => number | string | null> = {
      name: (c) => c.name.toLowerCase(),
      exposure: (c) => Math.min(...c.tags.map((t) => EXPOSURE_ORDER[t.kind] ?? 9), 9) * 1000 + (c.tags[0]?.label.toLowerCase().charCodeAt(6) ?? 0),
      sector: (c) => c.sector?.toLowerCase() ?? null,
      country: (c) => (c.fund ? null : c.country?.toLowerCase() ?? null),
      mcap: (c) => c.marketCap,
      pe: (c) => c.pe,
      day: (c) => c.dayPct,
      month: (c) => c.monthPct,
      range: (c) => (c.yearLowHigh && c.price !== null && c.yearLowHigh[1] > c.yearLowHigh[0] ? (c.price - c.yearLowHigh[0]) / (c.yearLowHigh[1] - c.yearLowHigh[0]) : null),
      upside: (c) => c.upside,
      earnings: (c) => c.earnings?.date ?? null,
    };
    const f = by[sort.key];
    return [...r].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      if (x === null || y === null) return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1;
      return (x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name)) * (x === y ? 1 : sort.dir);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, filters, sort, removed]);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setMsg(null);
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    setBusy(false);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMsg(j.error ?? 'Something went wrong.');
      return null;
    }
    router.refresh();
    return j;
  }

  async function add(m: SymbolMatch) {
    const r = await call('/api/companies', 'POST', { ticker: m.ticker, name: m.name });
    if (r) {
      setMsg(`Added ${r.name}.`);
      setQuery(m.ticker.toUpperCase());
    }
  }
  async function newList() {
    const name = prompt('Watchlist name');
    if (!name) return;
    const r = await call('/api/watchlists', 'POST', { name });
    if (r) setFilters((f) => ({ ...f, watchlist: [r.id] }));
  }
  async function deleteList(id: string) {
    const name = listName.get(id);
    if (!confirm(`Delete the “${name}” watchlist? Companies are kept.`)) return;
    await call(`/api/watchlists?id=${id}`, 'DELETE');
    setFilters((f) => ({ ...f, watchlist: f.watchlist.filter((x) => x !== id) }));
  }
  const toggleList = (w: Watchlist, t: string) =>
    call('/api/watchlists', 'PATCH', { id: w.id, tickers: w.tickers.includes(t) ? w.tickers.filter((x) => x !== t) : [...w.tickers, t] });

  /** Puts a company on a list or takes it off (one change at a time, so two people can edit at once). */
  async function setMember(t: string, list: { id: string } | { name: string }, on = true, quiet = false) {
    const r = await call('/api/watchlists/membership', 'POST', { ticker: t, ...list, ...('id' in list ? { on } : {}) });
    if (r && !quiet) toast(r.message);
    return r;
  }

  /** Removes rows after asking, then offers Undo (puts back each row, its note and its watchlists). */
  async function removeRows(list: CompanyRow[]) {
    const ok = list.filter((r) => r.removable);
    const held = list.filter((r) => !r.removable);
    if (!ok.length) {
      toast(`${held.map((r) => r.name).join(', ')} ${held.length === 1 ? 'is' : 'are'} in the portfolio’s record, so ${held.length === 1 ? 'it stays' : 'they stay'} on the list.`);
      return;
    }
    const yes = await confirmDialog({
      title: ok.length === 1 ? `Remove ${ok[0].name} (${ok[0].ticker})?` : `Remove ${ok.length} companies?`,
      body: (
        <>
          {ok.length > 1 && <p className="text-ink">{ok.map((r) => `${r.name} (${r.ticker})`).join(', ')}</p>}
          <p>{ok.length === 1 ? 'It comes off the Companies list and its watchlists.' : 'They come off the Companies list and their watchlists.'} Notes go too. Any assessment is kept.</p>
          {held.length > 0 && <p className="text-muted">Not removing {held.map((r) => r.name).join(', ')}: in the portfolio’s record.</p>}
        </>
      ),
      confirm: ok.length === 1 ? 'Remove' : `Remove ${ok.length}`,
      danger: true,
    });
    if (!yes) return;
    setBusy(true);
    // Hidden at once; the server's record of what went (note, watchlists) is what Undo puts back.
    setRemoved((x) => new Set([...x, ...ok.map((r) => r.ticker)]));
    const gone: { ticker: string; name: string; note: string; watchlists: string[] }[] = [];
    for (const r of ok) {
      const res = await fetch(`/api/companies?ticker=${encodeURIComponent(r.ticker)}`, { method: 'DELETE' });
      const j = await res.json().catch(() => null);
      if (res.ok) gone.push({ ticker: r.ticker, name: j?.removed?.name ?? r.name, note: j?.removed?.note ?? r.note, watchlists: j?.removed?.watchlists ?? r.watchlists });
      else setRemoved((x) => new Set([...x].filter((t) => t !== r.ticker)));
    }
    setBusy(false);
    if (!gone.length) return toast("Couldn't remove that. Try again.");
    setPicked((p) => p.filter((t) => !gone.some((g) => g.ticker === t)));
    if (gone.some((g) => g.ticker === open)) setOpen(null);
    router.refresh();
    toast(gone.length === 1 ? `Removed ${gone[0].name}.` : `Removed ${gone.length} companies.`, {
      action: {
        label: 'Undo',
        run: async () => {
          for (const r of gone) {
            await fetch('/api/companies', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker: r.ticker, name: r.name }) });
            if (r.note) await fetch('/api/companies', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker: r.ticker, note: r.note }) });
            for (const id of r.watchlists)
              await fetch('/api/watchlists/membership', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker: r.ticker, id, on: true }) });
          }
          setRemoved((x) => new Set([...x].filter((t) => !gone.some((g) => g.ticker === t))));
          router.refresh();
          toast(gone.length === 1 ? `${gone[0].name} is back.` : 'They are back.');
        },
      },
    });
  }

  function rowActions(c: CompanyRow) {
    return {
      open: () => router.push(`/companies/${encodeURIComponent(c.ticker)}`),
      openNewTab: () => window.open(`/companies/${encodeURIComponent(c.ticker)}`, '_blank'),
      toggleList: (w: Watchlist, on: boolean) => void setMember(c.ticker, { id: w.id }, on),
      newList: (name: string) => void setMember(c.ticker, { name }),
      compare: () => {
        setSelecting(true);
        setPicked((p) => (p.includes(c.ticker) ? p : [...p, c.ticker]));
        toast('Tick the companies to compare it with, then press Compare.');
      },
      notes: () => setOpen(c.ticker),
      copy: () => void copyText(c.ticker, `Copied ${c.ticker}.`),
      copyLink: () => void copyText(`${location.origin}/companies/${encodeURIComponent(c.ticker)}`, `Link to ${c.name} copied. Paste it anywhere.`),
      merge: () => {
        setOpen(c.ticker);
        toast('Pick the company to keep under “Merge into”.');
      },
      remove: () => void removeRows([c]),
    };
  }

  const toggle = (id: FilterId, v: string) => setFilters((f) => ({ ...f, [id]: f[id].includes(v) ? f[id].filter((x) => x !== v) : [...f[id], v] }));
  const active = (Object.keys(filters) as FilterId[]).flatMap((id) => filters[id].map((v) => ({ id, v })));

  const FILTERS: { id: FilterId; label: string }[] = [
    { id: 'portfolio', label: 'Portfolio' },
    { id: 'watchlist', label: 'Watchlist' },
    { id: 'sector', label: 'Sector' },
    { id: 'theme', label: 'Theme' },
    { id: 'country', label: 'Country' },
    { id: 'mcap', label: 'Market cap' },
    { id: 'pe', label: 'P/E' },
    { id: 'signal', label: 'Signals' },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <CompanySearch
          value={query}
          onChange={setQuery}
          known={known}
          onAdd={add}
          busy={busy}
          ours={rows}
          hidden={query.trim().length >= 2 ? searched.filter((c) => !matches(c)) : []}
          onClearFilters={() => setFilters(EMPTY)}
        />
        {FILTERS.map((f) => (
          <MultiSelect
            key={f.id}
            label={f.label}
            selected={filters[f.id]}
            options={optionsFor(f.id)}
            onToggle={(v) => toggle(f.id, v)}
            onClear={() => setFilters((x) => ({ ...x, [f.id]: [] }))}
            footer={
              f.id === 'watchlist' ? (
                <div className="flex items-center justify-between gap-3">
                  <button onClick={newList} className="text-xs text-link">+ New watchlist</button>
                  {filters.watchlist.length === 1 && (
                    <button onClick={() => deleteList(filters.watchlist[0])} className="text-xs text-muted hover:text-bad">Delete “{listName.get(filters.watchlist[0])}”</button>
                  )}
                </div>
              ) : null
            }
          />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 min-h-7 text-xs">
        {active.map(({ id, v }) => (
          <button key={`${id}:${v}`} onClick={() => toggle(id, v)} className="inline-flex items-center gap-1 rounded border border-accent-soft text-accent px-2 py-0.5 hover:border-accent" title="Remove filter">
            <span className="text-muted">{FILTERS.find((f) => f.id === id)!.label}:</span> {labelOf(id, v)} <span aria-hidden>×</span>
          </button>
        ))}
        {active.length > 0 && (
          <button onClick={() => setFilters(EMPTY)} className="text-muted hover:text-ink px-1">Clear all</button>
        )}
        <span className="ml-auto text-muted hidden md:inline">{shown.length} of {rows.length} · click a row to open it · right-click (or ⋯) for more</span>
        <span className="ml-auto md:ml-0 text-muted md:hidden">{shown.length} of {rows.length}</span>
        <button
          onClick={() => (selecting ? endSelect() : setSelecting(true))}
          aria-pressed={selecting}
          className={`px-2.5 py-1 rounded border text-xs ${selecting ? 'border-accent text-accent' : 'border-rule text-ink-2 hover:text-ink'}`}
        >
          {selecting ? 'Done selecting' : 'Select'}
        </button>
      </div>
      {msg && <p className="text-sm text-ink-2">{msg}</p>}

      <div className="bg-card border border-rule rounded-lg min-w-0">
        {/* Its own scroll area, so the header row stays in view while you scroll the list. */}
        <div className="overflow-auto max-h-[calc(100vh-4.5rem)] rounded-lg">
          <table className="w-full text-sm min-w-[1180px]">
            <thead className="text-xs text-muted">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-card [&>th]:shadow-[inset_0_-1px_0_var(--rule)]">
                {selecting ? (
                  <th className="pl-4 pr-0 py-2 w-6">
                    <input
                      type="checkbox"
                      aria-label="Select all shown"
                      checked={shown.length > 0 && shown.every((c) => picked.includes(c.ticker))}
                      onChange={(e) => setPicked(e.target.checked ? [...new Set([...picked, ...shown.map((c) => c.ticker)])] : picked.filter((t) => !shown.some((c) => c.ticker === t)))}
                      className="accent-[var(--accent)]"
                    />
                  </th>
                ) : (
                  <th className="w-2 p-0" aria-hidden />
                )}
                <Th sort={sort} setSort={setSort} k="name">Company</Th>
                <Th sort={sort} setSort={setSort} k="exposure">Exposure</Th>
                <Th sort={sort} setSort={setSort} k="sector">Sector</Th>
                <Th sort={sort} setSort={setSort} k="country">Country</Th>
                <Th sort={sort} setSort={setSort} k="mcap" className="text-right">Market cap</Th>
                <Th sort={sort} setSort={setSort} k="pe" className="text-right" title="Price ÷ last year's earnings per share; next year's estimate in grey">P/E</Th>
                <Th sort={sort} setSort={setSort} className="text-right">Price</Th>
                <Th sort={sort} setSort={setSort} k="day" className="text-right">Today</Th>
                <Th sort={sort} setSort={setSort} k="month" className="text-right">1 month</Th>
                <Th sort={sort} setSort={setSort} k="range" title="Where the price sits between its 12-month low and high">12-month range</Th>
                <Th sort={sort} setSort={setSort} k="upside" title="Sorts by upside to the average analyst target">Consensus</Th>
                <Th sort={sort} setSort={setSort} k="earnings">Next results</Th>
                <th className="w-8 pr-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => {
                const isOpen = open === c.ticker;
                return (
                  <Fragment key={c.ticker}>
                    <tr
                      className={`border-t border-rule cursor-pointer hover:bg-paper/70 group/row [&>td]:py-1.5 ${isOpen || menu?.row.ticker === c.ticker ? 'bg-paper/70' : ''} ${selecting && picked.includes(c.ticker) ? 'bg-accent-soft/30' : ''}`}
                      onClick={(e) => {
                        if (selecting) return pick(c.ticker);
                        // Clicking a row opens the company; Ctrl/⌘-click opens it in a new tab.
                        if (window.getSelection()?.toString()) return;
                        const href = `/companies/${encodeURIComponent(c.ticker)}`;
                        if (e.metaKey || e.ctrlKey) window.open(href, '_blank');
                        else router.push(href);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setMenu({ row: c, x: e.clientX, y: e.clientY });
                      }}
                    >
                      {selecting ? (
                      <td className="pl-4 pr-0" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={picked.includes(c.ticker)}
                          onChange={() => pick(c.ticker)}
                          aria-label={`Select ${c.name}`}
                          className="accent-[var(--accent)] disabled:opacity-30"
                        />
                      </td>
                      ) : (
                        <td className="p-0" />
                      )}
                      <td className="px-3 min-w-[13rem]">
                        <Link href={`/companies/${encodeURIComponent(c.ticker)}`} onClick={(e) => e.stopPropagation()} className="text-ink font-medium hover:underline underline-offset-4">
                          {c.name}
                        </Link>
                        <div className="text-xs text-muted flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <span>{c.ticker}</span>
                          <Signals list={c.signals} />
                        </div>
                      </td>
                      <td className="px-3">
                        <div className="flex items-center gap-1 max-w-[15rem]">
                          {c.tags.slice(0, 1).map((t, i) => (
                            <Pill key={i} tone={t.kind === 'held' ? 'accent' : 'plain'}>{t.label}</Pill>
                          ))}
                          {c.tags.length > 1 && (
                            <span className="text-[11px] text-muted whitespace-nowrap" title={c.tags.slice(1).map((t) => t.label).join('\n')}>+{c.tags.length - 1}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 text-xs text-ink-2 max-w-[11rem]" title={[c.industry, ...c.themes].filter(Boolean).join(' · ') || undefined}>
                        <div className="truncate">{c.sector ?? '-'}{c.themes.length > 0 && <span className="text-muted"> · {c.themes[0]}</span>}</div>
                      </td>
                      <td className="px-3 text-xs text-ink-2 whitespace-nowrap">{c.fund ? '-' : c.country ?? '-'}</td>
                      <td className="px-3 text-right num whitespace-nowrap">{bigUsd(c.marketCap)}</td>
                      <td className="px-3 text-right num whitespace-nowrap">
                        {c.pe === null ? '-' : c.pe.toFixed(1)}
                        {c.fwdPe !== null && <span className="text-xs text-muted ml-1.5">{c.fwdPe.toFixed(1)}</span>}
                      </td>
                      <td className="px-3 text-right num whitespace-nowrap">{usdOr(c)}</td>
                      <td className="px-3 text-right"><Move v={c.dayPct}>{pctS(c.dayPct)}</Move></td>
                      <td className="px-3 text-right"><Move v={c.monthPct}>{pctS(c.monthPct)}</Move></td>
                      <td className="px-3 w-44"><Range c={c} /></td>
                      <td className="px-3 whitespace-nowrap">
                        {c.analyst ? (
                          <>
                            <span className="text-ink">
                              {c.analyst.consensus ? (
                                <SourceLink href={analystUrl(c.ticker)} title="Open the ratings on Nasdaq.com">{c.analyst.consensus}</SourceLink>
                              ) : (
                                '-'
                              )}
                            </span>
                            {c.analyst.target && (
                              <span className="text-xs text-muted ml-2" title="Average price analysts expect in about a year">
                                target {usd(c.analyst.target)} (<Move v={c.upside}>{pctS(c.upside, 0)}</Move>)
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted">-</span>
                        )}
                      </td>
                      <td className="px-3 whitespace-nowrap">
                        {c.earnings ? (
                          <>
                            {day(c.earnings.date)} <span className="text-xs text-muted">{when(c.earnings.date)}{c.earnings.confirmed ? '' : ' · est.'}</span>
                          </>
                        ) : (
                          <span className="text-xs text-muted">-</span>
                        )}
                      </td>
                      <td className="pr-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setMenu({ row: c, x: r.right - 256, y: r.bottom + 4 });
                          }}
                          aria-label={`Actions for ${c.name}`}
                          aria-haspopup="menu"
                          className="w-7 h-7 rounded text-muted hover:text-ink hover:bg-card opacity-40 group-hover/row:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100"
                        >
                          ⋯
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-paper/70">
                        <td colSpan={14} className="pl-4 pr-4 pb-5 pt-2 relative">
                          <button onClick={() => setOpen(null)} className="absolute right-4 top-2 text-xs text-muted hover:text-ink z-10" aria-label="Close notes">Close ×</button>
                          <Detail
                            c={c}
                            others={rows.filter((r) => r.ticker !== c.ticker)}
                            watchlists={watchlists}
                            onToggle={toggleList}
                            onSave={(patch) => call('/api/companies', 'PATCH', { ticker: c.ticker, ...patch })}
                            onRemove={() => void removeRows([c])}
                            onMerge={async (keep) => {
                              const k = rows.find((r) => r.ticker === keep);
                              const yes = await confirmDialog({
                                title: `Merge ${c.ticker} into ${k?.name ?? keep} (${keep})?`,
                                body: <p>{c.ticker} disappears from the list. Its notes, watchlist places and results plan move to {keep}. Later searches for {c.ticker} land on {keep}.</p>,
                                confirm: 'Merge',
                              });
                              if (yes && (await call('/api/companies/merge', 'POST', { keep, drop: c.ticker }))) {
                                setOpen(keep);
                                toast(`Merged ${c.ticker} into ${keep}.`);
                              }
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!shown.length && (
                <tr>
                  <td colSpan={14} className="px-5 py-8 text-center text-muted">No matches.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {selecting && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-center gap-2 rounded-lg border border-accent-soft bg-card shadow-2xl px-4 py-2.5 text-sm max-w-[calc(100vw-2rem)]">
          <span className="text-ink-2 mr-1">
            <span className="text-ink font-medium num">{picked.length}</span> selected
          </span>
          <Link
            href={`/companies/compare?t=${picked.slice(0, 4).map(encodeURIComponent).join(',')}`}
            aria-disabled={picked.length < 2 || picked.length > 4}
            title={picked.length > 4 ? 'Compare takes up to four' : picked.length < 2 ? 'Pick at least two' : undefined}
            className={`px-3 py-1.5 rounded bg-ink text-paper text-xs font-medium ${picked.length < 2 || picked.length > 4 ? 'pointer-events-none opacity-40' : ''}`}
          >
            Compare{picked.length > 4 ? ' (max 4)' : ''}
          </Link>
          <div className="relative">
            <button onClick={() => setBulkLists((v) => !v)} disabled={!picked.length} className="px-3 py-1.5 rounded border border-rule-strong text-xs text-ink disabled:opacity-40">
              Add to watchlist ▾
            </button>
            {bulkLists && picked.length > 0 && (
              <div className="absolute bottom-full mb-2 left-0 w-60 rounded-lg border border-rule-strong bg-card shadow-2xl p-1.5">
                {watchlists.map((w) => (
                  <button
                    key={w.id}
                    onClick={async () => {
                      setBulkLists(false);
                      for (const t of picked) await setMember(t, { id: w.id }, true, true);
                      toast(`Added ${picked.length} to “${w.name}”.`);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded text-xs text-ink-2 hover:bg-paper hover:text-ink"
                  >
                    {w.name}
                  </button>
                ))}
                <button
                  onClick={async () => {
                    const name = window.prompt('Name the new watchlist');
                    if (!name?.trim()) return;
                    setBulkLists(false);
                    for (const t of picked) await setMember(t, { name: name.trim() }, true, true);
                    toast(`Added ${picked.length} to “${name.trim()}”.`);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded text-xs text-link hover:bg-paper"
                >
                  + New watchlist…
                </button>
              </div>
            )}
          </div>
          <button onClick={() => void removeRows(rows.filter((r) => picked.includes(r.ticker)))} disabled={!picked.length || busy} className="px-3 py-1.5 rounded border border-bad/40 text-xs text-bad disabled:opacity-40">
            Remove…
          </button>
          <button onClick={() => setPicked([])} disabled={!picked.length} className="text-xs text-muted hover:text-ink disabled:opacity-40">Clear</button>
          <button onClick={endSelect} className="text-xs text-muted hover:text-ink">Done</button>
        </div>
      )}
      {menu && <RowMenu row={menu.row} watchlists={watchlists} at={{ x: menu.x, y: menu.y }} actions={rowActions(menu.row)} onClose={() => setMenu(null)} />}
      <p className="text-xs text-muted">
        Sector, industry, country and market cap: Nasdaq stock screener. P/E: price ÷ last financial year&apos;s earnings per share, with next year&apos;s analyst estimate in grey (Zacks, via Nasdaq). Consensus: average analyst rating and 12-month target, from Nasdaq.com. Prices about 15 minutes delayed.
      </p>
    </div>
  );
}

function MultiSelect({
  label,
  options,
  selected,
  onToggle,
  onClear,
  footer,
}: {
  label: string;
  options: { value: string; label: string; count: number }[];
  selected: string[];
  onToggle: (v: string) => void;
  onClear: () => void;
  footer?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const list = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`px-2.5 py-1.5 rounded border text-xs whitespace-nowrap ${selected.length ? 'border-accent-soft text-accent' : 'border-rule text-ink-2 hover:text-ink'}`}
      >
        {label}
        {selected.length > 0 && <span className="ml-1 num">({selected.length})</span>} <span aria-hidden className="text-muted">▾</span>
      </button>
      {open && (
        <div className="absolute left-0 top-full mt-1 z-30 w-64 rounded-lg border border-rule-strong bg-card shadow-xl p-2">
          {options.length > 8 && (
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find a ${label.toLowerCase()}`} className="field-input w-full px-2 py-1 text-xs mb-1.5" />
          )}
          <ul className="max-h-72 overflow-y-auto">
            {list.map((o) => (
              <li key={o.value}>
                <label className={`flex items-center gap-2 px-1.5 py-1 rounded text-xs cursor-pointer hover:bg-paper ${o.count === 0 && !selected.includes(o.value) ? 'text-muted' : 'text-ink'}`}>
                  <input type="checkbox" checked={selected.includes(o.value)} onChange={() => onToggle(o.value)} className="accent-[var(--accent)]" />
                  <span className="flex-1 truncate">{o.label}</span>
                  <span className="text-muted num">{o.count}</span>
                </label>
              </li>
            ))}
            {!list.length && <li className="px-1.5 py-1 text-xs text-muted">None.</li>}
          </ul>
          {(selected.length > 0 || footer) && (
            <div className="border-t border-rule mt-1.5 pt-1.5 px-1.5 space-y-1.5">
              {selected.length > 0 && <button onClick={onClear} className="text-xs text-muted hover:text-ink">Clear {label.toLowerCase()}</button>}
              {footer}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function usdOr(c: CompanyRow) {
  if (c.price === null) return '-';
  if (c.currency === 'USD') return usd(c.price, 2);
  return `${c.currency === 'local' ? '' : c.currency + ' '}${c.price.toFixed(2)}`;
}

function Range({ c }: { c: CompanyRow }) {
  if (!c.yearLowHigh || c.price === null) return <span className="text-xs text-muted">-</span>;
  const [lo, hi] = c.yearLowHigh;
  const pos = hi > lo ? (c.price - lo) / (hi - lo) : 0.5;
  const f = (n: number) => (n >= 100 ? n.toFixed(0) : n.toFixed(n >= 10 ? 1 : 2));
  return (
    <div className="flex items-center gap-1.5 text-[10px] text-muted num" title={`12-month low ${lo.toFixed(2)} · high ${hi.toFixed(2)} · now ${Math.round(Math.min(1, Math.max(0, pos)) * 100)}% of the way up`}>
      <span className="w-7 text-right">{f(lo)}</span>
      <div className="relative h-1.5 flex-1 min-w-12 rounded-full bg-paper border border-rule">
        <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border-2 border-card" style={{ left: `calc(${Math.min(1, Math.max(0, pos)) * 100}% - 5px)`, background: 'var(--series-1)' }} />
      </div>
      <span className="w-7">{f(hi)}</span>
    </div>
  );
}

function Detail({
  c,
  others,
  watchlists,
  onToggle,
  onSave,
  onRemove,
  onMerge,
}: {
  c: CompanyRow;
  others: CompanyRow[];
  watchlists: Watchlist[];
  onToggle: (w: Watchlist, t: string) => void;
  onSave: (patch: { note?: string; earningsOverride?: string | null }) => void;
  onRemove: () => void;
  onMerge: (keep: string) => void;
}) {
  // Likely duplicates first: same first word of the name.
  const first = c.name.toLowerCase().split(/\s+/)[0];
  const mergeInto = [...others].sort((a, b) => Number(b.name.toLowerCase().startsWith(first)) - Number(a.name.toLowerCase().startsWith(first)) || a.name.localeCompare(b.name));
  const [note, setNote] = useState(c.note);
  const [date, setDate] = useState(c.earningsOverride ?? '');
  return (
    <div className="grid lg:grid-cols-3 gap-5 text-sm" onClick={(e) => e.stopPropagation()}>
      <div>
        <div className="text-xs text-muted mb-1">Notes</div>
        <textarea className="field-input w-full px-2.5 py-2 text-sm min-h-[5rem]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes on this company" />
        <button onClick={() => onSave({ note })} className="mt-2 px-3 py-1.5 rounded border border-rule text-xs hover:text-ink">Save note</button>
      </div>
      <div>
        <div className="text-xs text-muted mb-1">Watchlists</div>
        {watchlists.length ? (
          <div className="flex flex-wrap gap-2">
            {watchlists.map((w) => (
              <label key={w.id} className="inline-flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={w.tickers.includes(c.ticker)} onChange={() => onToggle(w, c.ticker)} /> {w.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted">Create a watchlist first.</p>
        )}
        <div className="flex flex-wrap gap-3 mt-4 text-xs">
          <Link href={`/companies/${encodeURIComponent(c.ticker)}`} className="text-link font-medium">Company page →</Link>
          {c.tags.filter((t) => t.href).map((t, i) => (
            <Link key={i} href={t.href!} className="text-link">{t.label} →</Link>
          ))}
          <Link href={`/assessments?ticker=${c.ticker}`} className="text-link">Start an assessment →</Link>
        </div>
      </div>
      <div>
        <div className="text-xs text-muted mb-1">Results date</div>
        <p className="text-xs text-muted mb-2">
          {c.earnings ? `Next: ${day(c.earnings.date, { year: true })} (${c.earnings.confirmed ? 'confirmed' : 'estimated'}).` : 'No date found.'} Set a confirmed date to override it across the site.
        </p>
        <div className="flex gap-2">
          <input type="date" className="field-input px-2 py-1 text-sm" value={date} onChange={(e) => setDate(e.target.value)} />
          <button onClick={() => onSave({ earningsOverride: date || null })} className="px-3 py-1.5 rounded border border-rule text-xs hover:text-ink">{date ? 'Set date' : 'Clear'}</button>
        </div>
        {c.analyst && c.analyst.buy !== null && (
          <p className="text-xs text-muted mt-4">
            Analysts: {c.analyst.buy} buy · {c.analyst.hold} hold · {c.analyst.sell} sell. Price targets range {usd(c.analyst.targetLow)}–{usd(c.analyst.targetHigh)}.
          </p>
        )}
        {c.priceError && <p className="text-xs text-caution mt-2">Price: {c.priceError}</p>}
        <div className="mt-5 pt-3 border-t border-rule space-y-2">
          <div className="text-xs text-muted">Tidy up</div>
          {c.removable ? (
            <button onClick={onRemove} className="text-xs text-ink-2 hover:text-bad">
              Remove from Companies
            </button>
          ) : (
            <p className="text-xs text-muted">It’s in the portfolio’s record, so it stays on the list.</p>
          )}
          <label className="flex items-center gap-2 text-xs">
            <span className="text-ink-2 whitespace-nowrap">Merge into</span>
            <select
              value=""
              disabled={!c.removable}
              onChange={(e) => {
                const keep = e.target.value;
                if (keep) onMerge(keep);
              }}
              className="field-input px-2 py-1 text-xs min-w-0 flex-1 disabled:opacity-40"
            >
              <option value="">{c.removable ? 'Choose the company to keep…' : 'Merge the other row into this one instead'}</option>
              {mergeInto.map((o) => (
                <option key={o.ticker} value={o.ticker}>{o.name} ({o.ticker})</option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

function Th({ k, children, className = '', sort, setSort, title }: { k?: SortKey; children: React.ReactNode; className?: string; sort: Sort; setSort: (k: SortKey) => void; title?: string }) {
  const on = k && sort.key === k;
  return (
    <th title={title} aria-sort={on ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className={`px-3 py-2 text-left font-medium whitespace-nowrap ${className}`}>
      {k ? (
        <button className={`inline-flex items-center gap-1 hover:text-ink ${on ? 'text-ink' : ''}`} onClick={() => setSort(k)}>
          {children}
          <span aria-hidden className={`text-[9px] ${on ? '' : 'opacity-0'}`}>{on && sort.dir === -1 ? '▼' : '▲'}</span>
        </button>
      ) : (
        children
      )}
    </th>
  );
}

const MARK_TONE = { good: 'text-good border-good/40', bad: 'text-bad border-bad/40', caution: 'text-caution border-caution/40', accent: 'text-accent border-accent/40' };

/** Signals as small marks; hover (or tap) one to see what it means. */
function Signals({ list }: { list: string[] }) {
  if (!list.length) return null;
  return (
    <span className="inline-flex items-center gap-1">
      {list.map((sig) => {
        const m = SIGNAL_MARK[sig] ?? { mark: '•', tone: 'caution' as const };
        return (
          <span key={sig} tabIndex={0} className="relative group/sig outline-none">
            <span aria-label={sig} className={`inline-flex items-center justify-center w-4 h-4 rounded border text-[9px] leading-none cursor-help ${MARK_TONE[m.tone]}`}>{m.mark}</span>
            <span role="tooltip" className="pointer-events-none absolute left-0 top-full mt-1.5 z-30 hidden group-hover/sig:block group-focus/sig:block whitespace-nowrap rounded border border-rule-strong bg-card px-2 py-1 text-[11px] text-ink shadow-xl">
              {sig}
            </span>
          </span>
        );
      })}
    </span>
  );
}

