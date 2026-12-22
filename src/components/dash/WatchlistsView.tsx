'use client';

// Watchlists tab: every list with its companies, expandable; create, rename, delete,
// add and remove companies.

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { CompanyRow, Watchlist } from '@/lib/server/companies';
import { AddCompany } from './AddCompany';
import { RowMenu, type RowMenuActions } from './RowMenu';
import { confirmDialog, copyText, toast } from '@/components/ui/Overlay';
import { Move, pctS } from './bits';
import { cameBack, recall, remember } from '@/lib/nav-memory';
import { COLUMN_BY_ID, DEFAULT_COLUMNS, UNIT } from './watchlist/columns';
import { ColumnsMenu } from './watchlist/ColumnsMenu';
import { HeaderMenu, isActive, passes, TagCell, TagFilter, type Filter, type Filters } from './watchlist/filters';
import { WatchPerformance } from './watchlist/WatchPerformance';
import { WatchHeatmap } from './watchlist/WatchHeatmap';
import { ExportDialog, FollowDialog, ImportDialog } from './watchlist/TransferDialog';
import type { Follow } from '@/lib/server/watchlist-follow';

type View = 'table' | 'performance' | 'heatmap';
type Density = 'compact' | 'comfortable';

function savePref(key: string, value: unknown) {
  void fetch('/api/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value }) }).catch(() => {});
}

/**
 * `transfer`: show Export and Import (the server decides who may; see canTransferWatchlists).
 * `follows`: lists that follow another Desk's list; given only when following is allowed (see canFollow).
 */
export function WatchlistsView({
  rows,
  watchlists,
  prefs = {},
  transfer = false,
  follows,
}: {
  rows: CompanyRow[];
  watchlists: Watchlist[];
  prefs?: Record<string, unknown>;
  transfer?: boolean;
  follows?: Follow[];
}) {
  // Column choices saved before tags existed (plain arrays) get the Tags column after Company.
  const [cols, setCols] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(
      Object.entries(prefs)
        .filter(([k]) => k.startsWith('wl:cols:'))
        .map(([k, v]) => {
          if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray((v as { cols?: unknown }).cols)) return [k.slice(8), (v as { cols: string[] }).cols];
          const old = Array.isArray(v) ? (v as string[]) : DEFAULT_COLUMNS;
          return [k.slice(8), old.includes('tags') ? old : [...old.slice(0, old.indexOf('name') + 1), 'tags', ...old.slice(old.indexOf('name') + 1)]];
        }),
    ),
  );
  const [filters, setFilters] = useState<Record<string, Filters>>({});
  const [tagState, setTagState] = useState<Record<string, { tagDefs: Watchlist['tagDefs']; tags: Watchlist['tags'] }>>({});
  const tagsOf = (w: Watchlist) => tagState[w.id] ?? { tagDefs: w.tagDefs, tags: w.tags };
  const tagOp = async (w: Watchlist, body: Record<string, unknown>, optimistic?: { tagDefs: Watchlist['tagDefs']; tags: Watchlist['tags'] }) => {
    if (optimistic) setTagState((x) => ({ ...x, [w.id]: optimistic }));
    const res = await fetch('/api/watchlists/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: w.id, ...body }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return toast(j.error ?? 'Could not save the tag.');
    setTagState((x) => ({ ...x, [w.id]: { tagDefs: j.tagDefs, tags: j.tags } }));
  };
  const setFilter = (wid: string, col: string, f: Filter | undefined) =>
    setFilters((x) => {
      const cur = { ...(x[wid] ?? {}) };
      if (f) cur[col] = f;
      else delete cur[col];
      return { ...x, [wid]: cur };
    });
  const [views, setViews] = useState<Record<string, View>>(() =>
    Object.fromEntries(Object.entries(prefs).filter(([k]) => k.startsWith('wl:view:')).map(([k, v]) => [k.slice(8), v as View])),
  );
  const [density, setDensity] = useState<Density>(prefs['wl:density'] === 'comfortable' ? 'comfortable' : 'compact');
  const [sort, setSort] = useState<Record<string, { id: string; dir: 1 | -1 } | undefined>>({});
  const colsOf = (id: string) => (cols[id] ?? DEFAULT_COLUMNS).filter((c) => COLUMN_BY_ID.has(c));
  const setColsFor = (id: string, list: string[]) => {
    setCols((c) => ({ ...c, [id]: list }));
    savePref(`wl:cols:${id}`, { v: 2, cols: list });
  };
  const setViewFor = (id: string, v: View) => {
    setViews((x) => ({ ...x, [id]: v }));
    savePref(`wl:view:${id}`, v);
  };
  const router = useRouter();
  const byTicker = useMemo(() => new Map(rows.map((r) => [r.ticker, r])), [rows]);
  const names = useMemo(() => new Map(rows.filter((r) => r.name !== r.ticker).map((r) => [r.ticker, r.name])), [rows]);
  const [open, setOpen] = useState<string[]>(() => (cameBack() ? recall<string[]>('watchlists:open') ?? [] : []));
  useEffect(() => remember('watchlists:open', open), [open]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ row: CompanyRow; list: Watchlist; x: number; y: number } | null>(null);
  const [exporting, setExporting] = useState<Watchlist | null>(null);
  const [importing, setImporting] = useState(false);
  const [following, setFollowing] = useState(false);
  const followCall = async (method: 'PATCH' | 'DELETE', id: string) => {
    const r = await fetch(method === 'DELETE' ? `/api/watchlists/follow?id=${encodeURIComponent(id)}` : '/api/watchlists/follow', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'PATCH' ? JSON.stringify({ id }) : undefined,
    });
    if (!r.ok) toast('Could not reach the Desk just now.');
    router.refresh();
  };

  async function member(t: string, body: { id: string; on: boolean } | { name: string }) {
    const r = await call('/api/watchlists/membership', 'POST', { ticker: t, ...body });
    if (r?.message) toast(r.message);
    return r;
  }

  function actionsFor(c: CompanyRow, list: Watchlist): RowMenuActions {
    const page = `/companies/${encodeURIComponent(c.ticker)}`;
    return {
      open: () => router.push(page),
      openNewTab: () => window.open(page, '_blank'),
      toggleList: (w, on) => void member(c.ticker, { id: w.id, on }),
      newList: (name) => void member(c.ticker, { name }),
      compare: () => router.push(`/companies/compare?t=${list.tickers.filter((t) => byTicker.has(t)).slice(0, 4).map(encodeURIComponent).join(',')}`),
      notes: () => router.push(`/companies?q=${encodeURIComponent(c.ticker)}`),
      copy: () => void copyText(c.ticker, `Copied ${c.ticker}.`),
      copyLink: () => void copyText(`${location.origin}/companies/${encodeURIComponent(c.ticker)}`, `Link to ${c.name} copied. Paste it anywhere.`),
      merge: () => router.push(`/companies?q=${encodeURIComponent(c.ticker)}`),
      remove: async () => {
        const yes = await confirmDialog({
          title: `Remove ${c.name} (${c.ticker}) from Companies?`,
          body: <p>It comes off the Companies list and every watchlist, not just “{list.name}”. Notes go too; any assessment is kept. To take it off this list only, use “Remove from “{list.name}”” instead.</p>,
          confirm: 'Remove',
          danger: true,
        });
        if (yes && (await call(`/api/companies?ticker=${encodeURIComponent(c.ticker)}`, 'DELETE'))) toast(`Removed ${c.name}.`);
      },
      removeFromList: {
        name: list.name,
        run: async () => {
          if (await member(c.ticker, { id: list.id, on: false }))
            toast(`Took ${c.name} off “${list.name}”.`, { action: { label: 'Undo', run: () => void member(c.ticker, { id: list.id, on: true }) } });
        },
      },
    };
  }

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

  async function create() {
    const name = prompt('Name the new watchlist');
    if (!name?.trim()) return;
    const r = await call('/api/watchlists', 'POST', { name: name.trim() });
    if (r?.id) setOpen((o) => [...o, r.id]);
  }
  async function rename(w: Watchlist) {
    const name = prompt('Rename the watchlist', w.name);
    if (!name?.trim() || name.trim() === w.name) return;
    await call('/api/watchlists', 'PATCH', { id: w.id, name: name.trim() });
  }
  async function remove(w: Watchlist) {
    if (!confirm(`Delete the “${w.name}” watchlist? The companies stay on the Companies page.`)) return;
    await call(`/api/watchlists?id=${w.id}`, 'DELETE');
  }
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={create} disabled={busy} className="px-3 py-1.5 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
          + New watchlist
        </button>
        {transfer && (
          <button onClick={() => setImporting(true)} disabled={busy} className="px-3 py-1.5 rounded border border-rule-strong text-sm text-ink-2 hover:text-ink disabled:opacity-50">
            Import watchlist
          </button>
        )}
        {follows && (
          <button onClick={() => setFollowing(true)} disabled={busy} className="px-3 py-1.5 rounded border border-rule-strong text-sm text-ink-2 hover:text-ink disabled:opacity-50">
            Follow a list
          </button>
        )}
        {watchlists.length > 0 && (
          <button onClick={() => setOpen(open.length === watchlists.length ? [] : watchlists.map((w) => w.id))} className="text-sm text-link">
            {open.length === watchlists.length ? 'Collapse all' : 'Expand all'}
          </button>
        )}
        <div className="ml-auto flex items-center gap-3 text-xs">
          <div className="inline-flex rounded-full border border-rule p-0.5" role="tablist" aria-label="Row spacing">
            {(['compact', 'comfortable'] as const).map((d) => (
              <button
                key={d}
                role="tab"
                aria-selected={density === d}
                onClick={() => {
                  setDensity(d);
                  savePref('wl:density', d);
                }}
                className={`px-2.5 py-0.5 rounded-full capitalize ${density === d ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}
              >
                {d}
              </button>
            ))}
          </div>
          <span className="text-muted">{watchlists.length} watchlist{watchlists.length === 1 ? '' : 's'}</span>
        </div>
      </div>
      {msg && <p className="text-sm text-bad">{msg}</p>}
      {!watchlists.length && <p className="text-sm text-muted py-8">No watchlists yet. Create one, or add companies to a list from the Companies table (+ List).</p>}

      <div className="space-y-2">
        {watchlists.map((w) => {
          const items = w.tickers.map((t) => byTicker.get(t)).filter((r): r is CompanyRow => !!r);
          const moves = items.map((r) => r.dayPct).filter((v): v is number => v !== null);
          const avg = moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : null;
          const isOpen = open.includes(w.id);
          const view: View = views[w.id] ?? 'table';
          const shownCols = colsOf(w.id).map((id) => COLUMN_BY_ID.get(id)!);
          const srt = sort[w.id];
          const tg = tagsOf(w);
          const tagSort = (r: CompanyRow) => {
            const t = tg.tags[r.ticker] ?? [];
            const i = t.length ? Math.min(...t.map((n) => tg.tagDefs.findIndex((d) => d.name === n))) : -1;
            return i < 0 ? null : i;
          };
          const sortFn = srt ? (srt.id === 'tags' ? tagSort : COLUMN_BY_ID.get(srt.id)?.sort) : undefined;
          const fl = filters[w.id] ?? {};
          const ownValues = (id: string, r: CompanyRow) => (id === 'tags' ? (tg.tags[r.ticker] ?? []) : null);
          const visible = w.tickers.filter((t) => {
            const r = byTicker.get(t);
            return !Object.keys(fl).length || (r ? passes(r, fl, COLUMN_BY_ID, ownValues) : false);
          });
          const ordered = sortFn
            ? [...visible].sort((a, b) => {
                const ra = byTicker.get(a);
                const rb = byTicker.get(b);
                const va = ra ? sortFn(ra) : null;
                const vb = rb ? sortFn(rb) : null;
                if (va === null || va === undefined) return 1;
                if (vb === null || vb === undefined) return -1;
                return (va < vb ? -1 : va > vb ? 1 : 0) * srt!.dir;
              })
            : visible;
          const optionsFor = (c: (typeof shownCols)[number]) => {
            const counts = new Map<string, number>();
            for (const r of items) for (const v of c.id === 'tags' ? (tg.tags[r.ticker] ?? []) : c.filter?.kind === 'values' ? c.filter.get(r) : []) counts.set(v, (counts.get(v) ?? 0) + 1);
            const list = [...counts].map(([value, count]) => ({ value, count }));
            return c.id === 'tags' ? list.sort((a, b) => tg.tagDefs.findIndex((d) => d.name === a.value) - tg.tagDefs.findIndex((d) => d.name === b.value)) : list.sort((a, b) => a.value.localeCompare(b.value));
          };
          const tagCounts = Object.fromEntries(tg.tagDefs.map((d) => [d.name, w.tickers.filter((t) => (tg.tags[t] ?? []).includes(d.name)).length]));
          const activeFilters = Object.entries(fl).filter(([, f]) => isActive(f));
          return (
            <section key={w.id} className="bg-card border border-rule rounded-lg">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <button onClick={() => toggle(w.id)} className="flex items-center gap-2 text-left" aria-expanded={isOpen}>
                  <span className="text-muted w-3">{isOpen ? '▾' : '▸'}</span>
                  <span className="font-serif text-xl text-ink">{w.name}</span>
                  <span className="text-xs text-muted">{w.tickers.length} compan{w.tickers.length === 1 ? 'y' : 'ies'}</span>
                </button>
                {avg !== null && (
                  <span className="text-xs text-muted">
                    average today <Move v={avg}>{pctS(avg)}</Move>
                  </span>
                )}
                {!isOpen && <span className="text-xs text-ink-2 truncate max-w-[40ch]">{items.map((r) => r.ticker).join(' · ')}</span>}
                {(() => {
                  const f = follows?.find((x) => x.watchlistId === w.id);
                  if (!f) return null;
                  return (
                    <span className="flex items-center gap-2 text-xs">
                      <span className={`px-1.5 py-0.5 rounded ${f.lastError ? 'bg-caution-bg text-caution' : 'bg-accent-soft text-accent'}`} title={f.lastError ?? 'Changes made here are replaced at the next sync.'}>
                        Follows {f.host}
                        {f.lastSyncedAt ? ` · ${new Date(f.lastSyncedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })}` : ''}
                        {f.lastError ? ' · not updating' : ''}
                      </span>
                      <button onClick={() => void followCall('PATCH', w.id)} className="text-link">Sync now</button>
                      <button onClick={() => void followCall('DELETE', w.id)} className="text-muted hover:text-ink">Stop following</button>
                    </span>
                  );
                })()}
                <span className="ml-auto flex items-center gap-3 text-xs">
                  <Link href={`/companies?list=${w.id}`} className="text-link">Open in Companies table</Link>
                  <button onClick={() => void copyText(`${location.origin}/w/${w.slug}`, `Link to “${w.name}” copied. Anyone on the Desk can open it.`)} className="text-link">
                    Copy link
                  </button>
                  {transfer && (
                    <button onClick={() => setExporting(w)} className="text-link">
                      Export
                    </button>
                  )}
                  <button onClick={() => rename(w)} className="text-muted hover:text-ink">Rename</button>
                  <button onClick={() => remove(w)} className="text-muted hover:text-bad">Delete</button>
                </span>
              </div>
              {isOpen && (
                <div className="border-t border-rule">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-rule">
                    <div className="inline-flex rounded-full border border-rule p-0.5 text-xs" role="tablist" aria-label="View">
                      {(['table', 'performance', 'heatmap'] as const).map((v) => (
                        <button key={v} role="tab" aria-selected={view === v} onClick={() => setViewFor(w.id, v)} className={`px-3 py-0.5 rounded-full capitalize ${view === v ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>
                          {v}
                        </button>
                      ))}
                    </div>
                    <div className="flex-1 min-w-[220px] max-w-md">
                      <AddCompany compact busy={busy} placeholder={`+ Add a company to ${w.name}`} ours={rows.map((r) => ({ ticker: r.ticker, name: r.name }))} exclude={w.tickers} onAdd={(m) => call('/api/watchlists/membership', 'POST', { ticker: m.ticker.toUpperCase(), id: w.id, on: true })} />
                    </div>
                    {view === 'table' && (
                      <TagFilter
                        defs={tg.tagDefs}
                        counts={tagCounts}
                        selected={fl.tags?.values ?? []}
                        onSelect={(names) => setFilter(w.id, 'tags', names.length ? { values: names } : undefined)}
                        onCreate={(name) => tagOp(w, { op: 'create', name, color: (tg.tagDefs.length % 8) + 1 }, { ...tg, tagDefs: [...tg.tagDefs, { name, color: (tg.tagDefs.length % 8) + 1 }] })}
                        onRename={(from, to) => tagOp(w, { op: 'rename', from, to })}
                        onColor={(name, color) => tagOp(w, { op: 'color', name, color }, { ...tg, tagDefs: tg.tagDefs.map((d) => (d.name === name ? { ...d, color } : d)) })}
                        onDelete={async (name) => {
                          const n = tagCounts[name] ?? 0;
                          if (n && !(await confirmDialog({ title: `Delete the “${name}” tag?`, body: `It comes off ${n} compan${n === 1 ? 'y' : 'ies'} on this list.`, confirm: 'Delete', danger: true }))) return;
                          setFilter(w.id, 'tags', fl.tags?.values?.filter((x) => x !== name).length ? { values: fl.tags.values.filter((x) => x !== name) } : undefined);
                          void tagOp(w, { op: 'delete', name });
                        }}
                      />
                    )}
                    {view === 'table' && (
                      <span className="ml-auto">
                        <ColumnsMenu value={colsOf(w.id)} onChange={(list) => setColsFor(w.id, list)} />
                      </span>
                    )}
                  </div>
                  {view === 'performance' && <WatchPerformance slug={w.slug} tickers={items.map((r) => r.ticker)} byTicker={byTicker} />}
                  {view === 'heatmap' && <WatchHeatmap rows={items} />}
                  {view === 'table' && activeFilters.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 px-4 py-1.5 border-b border-rule text-xs">
                      <span className="text-muted">
                        Showing {ordered.length} of {w.tickers.length}:
                      </span>
                      {activeFilters.map(([id, f]) => {
                        const c = COLUMN_BY_ID.get(id);
                        const u = c?.filter?.kind === 'range' ? UNIT[c.filter.unit] : null;
                        const n = (v: number | null | undefined) => (v === null || v === undefined || !u ? '…' : `${Math.round((v / u.k) * 100) / 100}${u.label === '%' ? '%' : u.label ? ` ${u.label}` : ''}`);
                        const lo = f.min !== null && f.min !== undefined;
                        const hi = f.max !== null && f.max !== undefined;
                        const text = f.values?.length ? f.values.join(' or ') : lo && hi ? `${n(f.min)} to ${n(f.max)}` : lo ? `at least ${n(f.min)}` : `up to ${n(f.max)}`;
                        return (
                          <span key={id} className="inline-flex items-center gap-1 rounded-full border border-rule-strong bg-paper px-2 py-0.5">
                            <span className="text-muted">{c?.label ?? id}:</span> <span className="text-ink truncate max-w-[30ch]">{text}</span>
                            <button className="text-muted hover:text-ink" onClick={() => setFilter(w.id, id, undefined)} aria-label={`Clear ${c?.label ?? id} filter`}>
                              ×
                            </button>
                          </span>
                        );
                      })}
                      <button className="text-link ml-1" onClick={() => setFilters((x) => ({ ...x, [w.id]: {} }))}>
                        Clear all
                      </button>
                    </div>
                  )}
                  {view === 'table' && (
                  <div className="overflow-x-auto">
                    <table className={`w-full ${density === 'compact' ? 'text-[13px]' : 'text-sm'}`}>
                      <thead className="text-xs text-muted">
                        <tr>
                          {shownCols.map((c, ci) => {
                            const on = srt?.id === c.id;
                            const col = c.id === 'tags' ? { ...c, sort: tagSort, filter: { kind: 'values' as const, get: () => [] } } : c;
                            return (
                              <th key={c.id} className={`font-medium px-3 ${density === 'compact' ? 'py-1.5' : 'py-2'} whitespace-nowrap ${ci === 0 ? 'pl-4' : ''} ${c.align === 'right' ? 'text-right' : 'text-left'}`} aria-sort={on ? (srt!.dir === 1 ? 'ascending' : 'descending') : undefined}>
                                <HeaderMenu
                                  col={col}
                                  label={c.label}
                                  align={c.align}
                                  sort={srt}
                                  onSort={(x) => setSort((y) => ({ ...y, [w.id]: x }))}
                                  filter={fl[c.id]}
                                  onFilter={(f) => setFilter(w.id, c.id, f)}
                                  options={col.filter?.kind === 'values' ? optionsFor(c) : []}
                                />
                              </th>
                            );
                          })}
                          <th className="pr-4" />
                        </tr>
                      </thead>
                      <tbody>
                        {ordered.map((t) => {
                          const r = byTicker.get(t);
                          return (
                            <tr
                              key={t}
                              className="border-t border-rule hover:bg-paper/70 group/row"
                              onContextMenu={(e) => {
                                if (!r) return;
                                e.preventDefault();
                                setMenu({ row: r, list: w, x: e.clientX, y: e.clientY });
                              }}
                            >
                              {shownCols.map((c, ci) => (
                                <td key={c.id} className={`px-3 ${density === 'compact' ? 'py-1' : 'py-2.5'} whitespace-nowrap ${ci === 0 ? 'pl-4' : ''} ${c.align === 'right' ? 'text-right num' : ''}`}>
                                  {c.id === 'tags' ? (
                                    <TagCell
                                      tags={tg.tags[t] ?? []}
                                      defs={tg.tagDefs}
                                      onChange={(next) => {
                                        const defs = [...tg.tagDefs, ...next.filter((n) => !tg.tagDefs.some((d) => d.name === n)).map((name, i) => ({ name, color: ((tg.tagDefs.length + i) % 8) + 1 }))];
                                        void tagOp(w, { op: 'set', ticker: t, tags: next }, { tagDefs: defs, tags: { ...tg.tags, [t]: next } });
                                      }}
                                    />
                                  ) : r ? (
                                    c.cell(r)
                                  ) : c.id === 'ticker' ? (
                                    t
                                  ) : c.id === 'name' ? (
                                    <span className="text-muted">No data</span>
                                  ) : null}
                                </td>
                              ))}
                              <td className="pr-3 text-right whitespace-nowrap">
                                {r ? (
                                  <button
                                    onClick={(e) => {
                                      const b = e.currentTarget.getBoundingClientRect();
                                      setMenu({ row: r, list: w, x: b.right - 256, y: b.bottom + 4 });
                                    }}
                                    aria-label={`Actions for ${r.name}`}
                                    aria-haspopup="menu"
                                    className={`${density === 'compact' ? 'w-6 h-6' : 'w-7 h-7'} rounded text-muted hover:text-ink hover:bg-card opacity-40 group-hover/row:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100`}
                                  >
                                    ⋯
                                  </button>
                                ) : (
                                  <button onClick={() => call('/api/watchlists/membership', 'POST', { ticker: t, id: w.id, on: false })} className="text-xs text-muted hover:text-bad" aria-label={`Remove ${t} from ${w.name}`}>
                                    Remove
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {exporting && <ExportDialog list={exporting} names={names} onClose={() => setExporting(null)} />}
      {following && (
        <FollowDialog
          onClose={() => setFollowing(false)}
          onDone={(id) => {
            setFollowing(false);
            setOpen((o) => (o.includes(id) ? o : [...o, id]));
            router.refresh();
          }}
        />
      )}
      {importing && (
        <ImportDialog
          watchlists={watchlists}
          onClose={() => setImporting(false)}
          onDone={(id) => {
            setImporting(false);
            setOpen((o) => (o.includes(id) ? o : [...o, id]));
            setTagState((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== id)));
            router.refresh();
          }}
        />
      )}
      {menu && <RowMenu row={menu.row} watchlists={watchlists} at={{ x: menu.x, y: menu.y }} actions={actionsFor(menu.row, menu.list)} onClose={() => setMenu(null)} />}
    </div>
  );
}
