'use client';

// Quick add in a small window: finds the companies in what you're reading (or what you type),
// then one click to put one on a watchlist, with an optional tag.

import { useEffect, useState } from 'react';

type Match = { ticker: string; name: string; exchange: string; on: string[] };
type List = { id: string; name: string; count: number; tags: string[] };
const NEW = '__new__';

export function QuickAdd({ selection, title: rawTitle, url }: { selection: string; title: string; url: string }) {
  // Page titles often end with the site's name ("… | Financial Times"); drop it.
  const title = rawTitle.replace(/\s+[|–—-]\s+[^|–—-]{2,40}$/, '').trim();
  const first = selection || title || url;
  const [q, setQ] = useState(first);
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<Match[] | null>(null);
  const [lists, setLists] = useState<List[]>([]);
  const [list, setList] = useState('');
  const [tag, setTag] = useState('');
  // "＋ New list…" in the List menu: type a name, and the first Add creates it.
  const [newName, setNewName] = useState('');
  const creating = list === NEW;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function search(text: string, fallback?: string) {
    if (!text.trim()) return setResults([]);
    setBusy(true);
    setErr(null);
    try {
      let j = await (await fetch(`/api/quick?op=search&q=${encodeURIComponent(text)}`)).json();
      // Nothing in the headline? Try the link.
      if (!j.results?.length && fallback) j = await (await fetch(`/api/quick?op=search&q=${encodeURIComponent(fallback)}`)).json();
      setResults(j.results ?? []);
      setQuery(j.query ?? text);
    } catch {
      setErr('Could not reach the Desk.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void fetch('/api/quick')
      .then((r) => r.json())
      .then((j) => {
        setLists(j.lists ?? []);
        setList(j.lists?.[0]?.id ?? NEW);
      })
      .catch(() => setErr('Could not load your watchlists.'));
    const t = first ? setTimeout(() => void search(first, !selection && title && url ? url : undefined), 0) : undefined;
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once with what the bookmark passed
  }, []);

  async function add(m: Match) {
    const name = newName.trim();
    if (creating && !name) return setErr('Name the new list first.');
    setBusy(true);
    setErr(null);
    const target = creating ? { newList: name } : { watchlistId: list, tag: tag || null };
    const res = await fetch('/api/quick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticker: m.ticker, ...target }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(j.error ?? 'Could not add it.');
    setDone(j.message);
    let listName = lists.find((l) => l.id === list)?.name ?? '';
    if (creating && j.watchlistId) {
      // Show the new (or matching) list as chosen, so a second Add goes to it too.
      const known = lists.find((l) => l.id === j.watchlistId);
      listName = known?.name ?? name;
      if (!known) setLists((ls) => [...ls, { id: j.watchlistId, name, count: 0, tags: [] }]);
      setList(j.watchlistId);
      setNewName('');
    }
    setLists((ls) => ls.map((l) => (l.id === (j.watchlistId ?? list) ? { ...l, count: l.count + (j.added ? 1 : 0) } : l)));
    setResults((rs) => rs?.map((r) => (r.ticker === m.ticker ? { ...r, on: [...new Set([...r.on, listName])] } : r)) ?? null);
    // Opened by the bookmark or the Chrome extension (x=1): close once added.
    if (window.opener || new URLSearchParams(window.location.search).get('x') === '1') setTimeout(() => window.close(), 1800);
  }

  const current = lists.find((l) => l.id === list);
  return (
    <div className="max-w-md mx-auto space-y-4">
      <div className="flex items-baseline justify-between">
        <h1 className="font-serif text-2xl text-ink">Add to watchlist</h1>
        <a href="/companies?tab=watchlists" target="_blank" rel="noreferrer" className="text-xs text-link">
          Open watchlists ↗
        </a>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search(q);
        }}
        className="flex gap-2"
      >
        <input autoFocus className="field-input flex-1 min-w-0 px-3 py-2 text-sm" placeholder="Company name, ticker, or a headline" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <button className="px-3 py-2 rounded bg-ink text-paper text-sm disabled:opacity-50" disabled={busy}>
          Search
        </button>
      </form>

      <div className="grid grid-cols-2 gap-2 text-sm">
        <label>
          <span className="block text-xs text-muted mb-1">List</span>
          <select className="field-input w-full px-2 py-1.5" value={list} onChange={(e) => (setList(e.target.value), setTag(''))}>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.count})
              </option>
            ))}
            <option value={NEW}>＋ New list…</option>
          </select>
        </label>
        <label>
          <span className="block text-xs text-muted mb-1">Tag</span>
          <select className="field-input w-full px-2 py-1.5" value={tag} onChange={(e) => setTag(e.target.value)} disabled={creating || !current?.tags.length}>
            <option value="">No tag</option>
            {current?.tags.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      {creating && (
        <label className="block text-sm">
          <span className="block text-xs text-muted mb-1">New list name</span>
          <input autoFocus className="field-input w-full px-2 py-1.5" maxLength={60} placeholder="e.g. Nuclear" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <span className="block text-xs text-muted mt-1">Created when you add the first company.</span>
        </label>
      )}

      {done && <p className="text-sm text-good">✓ {done}</p>}
      {err && <p className="text-sm text-bad">{err}</p>}

      <div>
        {busy && !results && <p className="text-sm text-muted">Looking…</p>}
        {query && results && results.length > 0 && query !== q && <p className="text-xs text-muted mb-1.5">Found in what you were reading: {query}</p>}
        {results && !results.length && !busy && <p className="text-sm text-muted">Nothing matched. Try the company’s name or ticker.</p>}
        <ul className="divide-y divide-rule rounded-lg border border-rule bg-card">
          {results?.map((m) => {
            const here = current && m.on.includes(current.name);
            return (
              <li key={m.ticker} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-ink truncate">{m.name}</div>
                  <div className="text-xs text-muted">
                    {m.ticker} · {m.exchange}
                    {m.on.length > 0 && ` · on ${m.on.join(', ')}`}
                  </div>
                </div>
                <button onClick={() => add(m)} disabled={busy || !list || (creating && !newName.trim()) || !!here} className="px-3 py-1 rounded border border-rule-strong text-sm text-ink hover:bg-paper disabled:opacity-40">
                  {here ? 'Added' : 'Add'}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
