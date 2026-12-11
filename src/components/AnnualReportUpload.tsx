'use client';

// Assess a company that doesn't file with the SEC: pick its listing, upload its annual
// report, check the figures read from it, then create the assessment.

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AR_FIELDS, type ArExtraction, type ArFigure, type ArListing } from '@/lib/annual-report';

interface Match { ticker: string; name: string; exchange: string }

const scaleOf = (kind: string) => (kind === 'perShare' ? 1 : 1e6);
const fmt = (v: number | null, kind: string) =>
  v === null
    ? ''
    : kind === 'perShare'
      ? String(Number(v.toFixed(4)))
      : (v / 1e6).toLocaleString('en-GB', { maximumFractionDigits: kind === 'shares' ? 2 : 1 });

type Mode = 'find' | 'link' | 'upload';
interface Candidate { url: string; title: string; year: string | null; kind: string; source: string }
type Problem = { text: string; links?: { url: string; text: string }[] };

/** Plain-English explanation of a failed request, when the server didn't give one. */
export function explainStatus(status: number): string {
  if (status === 413) return 'The file is too big to send to the server. Use "Paste a link" instead, so the server downloads the report itself.';
  if (status === 401) return "You've been signed out. Reload the page and sign in again.";
  if (status === 408 || status === 504) return 'This took too long and the server gave up. Try again; if it keeps happening, try one report at a time.';
  if (status === 429) return 'Too many requests at once. Wait a minute and try again.';
  if (status >= 500) return `Something went wrong on the server (error ${status}). Try again in a minute.`;
  return `The request didn't work (error ${status}). Try again.`;
}

async function post<T>(url: string, body: BodyInit, json: boolean): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', body, headers: json ? { 'Content-Type': 'application/json' } : undefined });
  } catch {
    throw Object.assign(new Error("Couldn't reach Desk. Check your internet connection and try again."), { links: [] });
  }
  const j = await res.json().catch(() => null);
  if (res.ok && j) return j as T;
  throw Object.assign(new Error(j?.error ?? explainStatus(res.status)), { links: j?.links ?? [] });
}

/** Text of each page of a PDF, read in the browser, so a large file never has to be uploaded. */
async function pagesInBrowser(file: File): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.map((t) => t.replace(/[ \t]+/g, ' ').slice(0, 60_000));
}

export function AnnualReportUpload({ open, search = '' }: { open: boolean; search?: string }) {
  const router = useRouter();
  const [listing, setListing] = useState<ArListing | null>(null);
  const [mode, setMode] = useState<Mode>('find');
  const [files, setFiles] = useState<File[]>([]);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<Problem | null>(null);
  const [found, setFound] = useState<Candidate[] | null>(null);
  const [reading, setReading] = useState<string | null>(null);
  const [ex, setEx] = useState<ArExtraction | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [show, setShow] = useState<string | null>(null);

  const READING = 'Reading the report. This usually takes one to two minutes…';
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr({ text: (e as Error).message, links: (e as { links?: Problem['links'] }).links });
    } finally {
      setBusy(null);
    }
  }
  const done = (j: ArExtraction) => {
    setEx(j);
    setEdits({});
  };

  async function readLink(url: string) {
    setReading(url);
    await run(`Downloading and reading the report. This usually takes one to two minutes…`, async () =>
      done(await post<ArExtraction>('/api/annual-report/read', JSON.stringify({ url, company: listing?.name }), true)),
    );
  }

  async function find() {
    if (!listing) return;
    setFound(null);
    let list: Candidate[] = [];
    await run('Looking for the latest report on SEC EDGAR and the company\'s website. This can take up to a minute…', async () => {
      list = (await post<{ candidates: Candidate[] }>('/api/annual-report/find', JSON.stringify({ listing }), true)).candidates;
      setFound(list);
    });
    // Read the best match straight away; the others stay listed in case it's the wrong one.
    if (list[0]) await readLink(list[0].url);
  }

  async function upload() {
    if (!files.length) return;
    await run(READING, async () => {
      const big = files.reduce((a, f) => a + f.size, 0) > 25 * 1024 * 1024;
      let read: { name: string; pages: string[] }[] | null = null;
      try {
        read = await Promise.all(files.map(async (f) => ({ name: f.name, pages: await pagesInBrowser(f) })));
      } catch {
        if (big) throw new Error("Couldn't open the PDF in your browser, and it's too big to upload. Use \"Paste a link\" instead.");
      }
      if (read) {
        const body = JSON.stringify({ files: read, sourceUrl: link.trim() || undefined, company: listing?.name });
        if (body.length > 28 * 1024 * 1024) throw new Error('The report has too much text to send in one go. Upload one report at a time.');
        return done(await post<ArExtraction>('/api/annual-report/read', body, true));
      }
      // Fallback: send the PDFs themselves for the server to open.
      const form = new FormData();
      files.forEach((f) => form.append('file', f));
      if (link.trim()) form.append('sourceUrl', link.trim());
      if (listing) form.append('company', listing.name);
      done(await post<ArExtraction>('/api/annual-report/read', form, false));
    });
  }

  const years = useMemo(() => (ex?.years ?? []).slice(0, 5), [ex]);
  const figOf = (field: string, end: string): ArFigure | undefined => ex?.figures.find((f) => f.field === field && f.periodEnd === end);
  const key = (field: string, end: string) => `${field}|${end}`;

  async function create() {
    if (!ex || !listing) return;
    const out: { field: string; periodEnd: string; value: number | null }[] = [];
    for (const [k, raw] of Object.entries(edits)) {
      const [field, periodEnd] = k.split('|');
      const meta = AR_FIELDS.find((f) => f.key === field)!;
      const t = raw.trim().replace(/,/g, '');
      if (t === '') out.push({ field, periodEnd, value: null });
      else {
        const n = Number(t);
        if (!Number.isFinite(n)) return setErr({ text: `${meta.label} ${periodEnd.slice(0, 4)}: "${raw}" is not a number.` });
        out.push({ field, periodEnd, value: n * scaleOf(meta.kind) });
      }
    }
    setBusy('Building the assessment…');
    setErr(null);
    try {
      const res = await fetch('/api/annual-report/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: ex.id, listing, edits: out }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? 'Could not create the assessment.');
      router.push(`/a/${j.id}`);
    } catch (e) {
      setErr({ text: (e as Error).message });
      setBusy(null);
    }
  }

  if (!open)
    return (
      <p className="mt-6 text-sm text-ink-2">
        Company without SEC financial data (BAE Systems, most London or Johannesburg listings, or a recent IPO)?{' '}
        <Link href="/assessments?upload=1" className="text-link">Assess it from its annual report or prospectus</Link>
      </p>
    );

  return (
    <section className="border border-rule rounded-lg bg-card p-5">
      <div className="flex items-baseline gap-3 mb-1">
        <h2 className="font-serif text-2xl">Assess from an annual report</h2>
        <Link href="/assessments" className="ml-auto text-sm text-muted hover:text-ink">Close</Link>
      </div>
      <p className="text-xs text-muted mb-4 max-w-2xl">
        For companies without SEC financial data: non-US listings, and recent IPOs such as Bending Spoons or SpaceX that have a prospectus but no annual report yet. The key figures are read from the report&apos;s financial statements, each one checked against the page it came from. You check them before the assessment is created. Banks, insurers and property companies are not supported this way yet.
      </p>

      {!ex ? (
        <div className="space-y-4">
          <ListingPicker initial={search} value={listing} onChange={(l) => { setListing(l); setFound(null); setErr(null); }} />
          <div>
            <span className="block text-xs text-muted mb-1.5">Annual report, or IPO prospectus for a company that listed recently</span>
            <div className="inline-flex rounded border border-rule overflow-hidden text-sm" role="tablist">
              {(
                [
                  ['find', 'Find it for me'],
                  ['link', 'Paste a link'],
                  ['upload', 'Upload PDF'],
                ] as const
              ).map(([m, l]) => (
                <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr(null); }} className={`px-3 py-1.5 ${mode === m ? 'bg-rule-strong text-ink font-medium' : 'text-ink-2 hover:text-ink'}`}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          {mode === 'find' && (
            <div className="space-y-3">
              <p className="text-xs text-muted max-w-2xl">
                Looks up the latest annual report (or the IPO prospectus) on SEC EDGAR for US-listed companies, or searches the company&apos;s website with AI for everyone else, then reads it. Check it picked the right year.
              </p>
              <button onClick={find} disabled={!listing || !!busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
                Find and read the latest report
              </button>
              {found && found.length > 0 && (
                <ul className="text-sm border border-rule rounded divide-y divide-rule max-w-2xl">
                  {found.map((c) => (
                    <li key={c.url} className="flex items-center gap-3 px-3 py-2">
                      <div className="flex-1 min-w-0">
                        <a href={c.url} target="_blank" rel="noreferrer" className="text-link truncate block">{c.title}</a>
                        <span className="text-xs text-muted">{[c.kind, c.year, c.source].filter(Boolean).join(' · ')}</span>
                      </div>
                      {reading === c.url && busy ? (
                        <span className="text-xs text-muted">reading…</span>
                      ) : (
                        <button onClick={() => readLink(c.url)} disabled={!!busy} className="text-xs text-link disabled:opacity-50">{reading === c.url ? 'Read again' : 'Read this one'}</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {mode === 'link' && (
            <div className="space-y-3">
              <label className="block text-sm">
                <span className="block text-xs text-muted mb-1">Link to the report PDF on the company&apos;s website, or to the filing on SEC EDGAR. The server downloads it, so there&apos;s no size limit to worry about.</span>
                <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" className="field-input px-2.5 py-1.5 text-sm w-full max-w-xl" />
              </label>
              <button onClick={() => readLink(link.trim())} disabled={!listing || !link.trim() || !!busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
                Read the report
              </button>
            </div>
          )}

          {mode === 'upload' && (
            <div className="space-y-4">
              <label className="block text-sm">
                <span className="block text-xs text-muted mb-1">PDF, up to three. Add earlier years&apos; reports for a longer history. Any size: the text is read in your browser and only that is sent.</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 3))}
                  className="text-sm file:mr-3 file:px-3 file:py-1.5 file:rounded file:border file:border-rule file:bg-paper file:text-ink file:text-sm file:cursor-pointer"
                />
              </label>
              <label className="block text-sm">
                <span className="block text-xs text-muted mb-1">Link to the same report online (optional; lets each figure open at its page)</span>
                <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" className="field-input px-2.5 py-1.5 text-sm w-full max-w-xl" />
              </label>
              <button onClick={upload} disabled={!listing || !files.length || !!busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
                Read the report
              </button>
            </div>
          )}
          {!listing && <p className="text-xs text-muted">Pick the company first.</p>}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="text-sm">
            <p>
              <span className="font-medium">{ex.company}</span> · figures in {ex.currency}, shown in millions (per-share figures in {ex.currency}) · price from{' '}
              <span className="font-mono">{listing?.symbol}</span> ({listing?.exchange})
            </p>
            <p className="text-xs text-muted mt-1">
              Read {ex.files.map((f) => `${f.name} (pages ${f.readPages.join(', ')} of ${f.pages})`).join('; ')}.{' '}
              {ex.figures.filter((f) => f.status === 'verified').length} figures checked against the report
              {ex.figures.some((f) => f.status === 'unverified') ? `, ${ex.figures.filter((f) => f.status === 'unverified').length} could not be checked (marked ?, left out unless you enter them)` : ''}.
            </p>
          </div>
          {ex.checks.length > 0 && (
            <ul className="text-xs text-caution list-disc pl-4 space-y-0.5">{ex.checks.map((c) => <li key={c}>{c}</li>)}</ul>
          )}
          <div className="overflow-x-auto -mx-5">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="text-xs text-muted border-b border-rule">
                <tr>
                  <th className="pl-5 px-2 py-2 text-left font-medium">Figure</th>
                  {years.map((y) => <th key={y.periodEnd} className="px-2 py-2 text-right font-medium">Year to {y.periodEnd}</th>)}
                </tr>
              </thead>
              <tbody>
                {AR_FIELDS.map((f) => (
                  <tr key={f.key} className="border-t border-rule align-top">
                    <td className="pl-5 px-2 py-1.5">
                      {f.label}
                      {f.essential && <span className="text-muted"> *</span>}
                      <span className="block text-[11px] text-muted">{f.kind === 'shares' ? 'millions of shares' : f.kind === 'perShare' ? `${ex.currency} per share` : `${ex.currency} millions`}</span>
                    </td>
                    {years.map((y) => {
                      const g = figOf(f.key, y.periodEnd);
                      const k = key(f.key, y.periodEnd);
                      const edited = k in edits;
                      const val = edited ? edits[k] : g && g.status !== 'unverified' ? fmt(g.value, f.kind) : '';
                      return (
                        <td key={y.periodEnd} className="px-2 py-1.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {g && (
                              <button
                                onClick={() => setShow(show === k ? null : k)}
                                title={g.status === 'unverified' ? g.why : `Page ${g.page}: ${g.quote}`}
                                className={`text-[11px] ${g.status === 'unverified' ? 'text-caution' : 'text-muted hover:text-ink'}`}
                              >
                                {g.status === 'unverified' ? '?' : `p${g.page}`}
                              </button>
                            )}
                            <input
                              value={val}
                              onChange={(e) => setEdits((x) => ({ ...x, [k]: e.target.value }))}
                              placeholder="-"
                              className={`field-input px-1.5 py-1 text-sm w-28 text-right num ${edited ? 'bg-caution-bg' : ''}`}
                              aria-label={`${f.label} ${y.periodEnd}`}
                            />
                          </div>
                          {show === k && g && (
                            <p className="mt-1 text-[11px] text-left text-ink-2 bg-paper border border-rule rounded px-2 py-1 max-w-[22rem] ml-auto">
                              {g.status === 'unverified' ? <span className="text-caution">{g.why} </span> : null}
                              {g.file ? `${g.file}, ` : ''}page {g.page}: “{g.quote}” {g.printed ? `· printed ${g.printed}` : ''}
                            </p>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">* needed for a full assessment. Click p12 (or ?) to see the line a figure came from. Anything you type replaces the figure read; clear a box to leave a figure out.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button onClick={create} disabled={!!busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
              Create assessment
            </button>
            <button onClick={() => { setEx(null); setEdits({}); }} className="text-sm text-muted hover:text-ink">Start again</button>
          </div>
        </div>
      )}
      {busy && <p className="mt-3 text-sm text-muted">{busy}</p>}
      {err && (
        <div className="mt-3 text-sm">
          <p className="text-bad">{err.text}</p>
          {err.links && err.links.length > 0 && (
            <ul className="mt-2 border border-rule rounded divide-y divide-rule max-w-2xl">
              {err.links.map((l) => (
                <li key={l.url} className="flex items-center gap-3 px-3 py-2">
                  <a href={l.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 truncate text-link">{l.text}</a>
                  <button onClick={() => readLink(l.url)} disabled={!!busy} className="text-xs text-link disabled:opacity-50">Read this one</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function ListingPicker({ initial, value, onChange }: { initial: string; value: ArListing | null; onChange: (l: ArListing | null) => void }) {
  const [term, setTerm] = useState(initial);
  const [results, setResults] = useState<Match[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (term.trim().length < 2) return;
    const ctl = new AbortController();
    timer.current = setTimeout(async () => {
      try {
        const r = await fetch(`/api/companies/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        setResults(((await r.json()).results ?? []) as Match[]);
      } catch {
        /* typing on */
      }
    }, 250);
    return () => ctl.abort();
  }, [term]);

  if (value)
    return (
      <p className="text-sm">
        <span className="block text-xs text-muted mb-1">Listing (its price is used)</span>
        <span className="font-mono">{value.symbol}</span> {value.name} · {value.exchange}{' '}
        <button onClick={() => onChange(null)} className="text-xs text-link ml-2">change</button>
      </p>
    );
  return (
    <div className="text-sm max-w-xl">
      <label className="block text-xs text-muted mb-1" htmlFor="ar-listing">Company (pick its home listing, e.g. BAE Systems on the London Stock Exchange)</label>
      <input id="ar-listing" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Company name" className="field-input px-2.5 py-1.5 text-sm w-full" autoComplete="off" />
      {term.trim().length >= 2 && results.length > 0 && (
        <ul className="mt-1 border border-rule rounded bg-paper divide-y divide-rule">
          {results.map((m) => (
            <li key={m.ticker}>
              <button onClick={() => { onChange({ symbol: m.ticker, name: m.name, exchange: m.exchange }); setTerm(''); setResults([]); }} className="w-full text-left px-2.5 py-1.5 hover:bg-card flex gap-3">
                <span className="font-mono w-24 shrink-0">{m.ticker}</span>
                <span className="flex-1 truncate">{m.name}</span>
                <span className="text-xs text-muted">{m.exchange}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
