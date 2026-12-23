'use client';

// Create an access code, copy the widget script, and switch codes off.

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { WidgetToken } from '@/lib/server/widget';
import { widgetScript } from '@/lib/widget-script';
import { quickAddScript, readQuickAddScript, type OtherDesk } from '@/lib/quick-add-script';
import { Panel } from '@/components/dash/bits';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' });

export function WidgetSetup({ codes, origin }: { codes: WidgetToken[]; origin: string }) {
  const router = useRouter();
  const [script, setScript] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [quickCode, setQuickCode] = useState<string | null>(null);
  const [thisName, setThisName] = useState('');
  const [other, setOther] = useState<{ text: string; name: string }>({ text: '', name: '' });
  const otherDesk: OtherDesk | null = (() => {
    const r = other.text.trim() ? readQuickAddScript(other.text) : null;
    return r && r.origin !== origin ? { origin: r.origin, code: r.code, name: other.name.trim() || r.name || 'Other Desk' } : null;
  })();
  const otherError = other.text.trim() && !otherDesk ? (readQuickAddScript(other.text) ? 'That script is for this Desk; paste the other Desk’s.' : 'That isn’t a quick-add script. Copy the whole script from the other Desk’s Phone widget page.') : null;
  const quick = quickCode ? quickAddScript(quickCode, origin, { name: thisName || undefined, more: otherDesk ? [otherDesk] : [] }) : null;
  const [quickCopied, setQuickCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/widget/codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'Phone' }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not create a code.');
      setScript(widgetScript(j.token, origin));
      setCopied(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // React won't render a javascript: link, so the bookmark's address is set directly.
  const bookmark = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const js = `javascript:(()=>{const s=String(getSelection()||'').trim().slice(0,300);window.open(${JSON.stringify(origin + '/quick?')}+new URLSearchParams({q:s,t:document.title.slice(0,300),u:location.href.slice(0,600)}),'deskquick','width=460,height=660')})()`;
    bookmark.current?.setAttribute('href', js);
  }, [origin]);

  async function createQuick() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch('/api/widget/codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'Quick add', scopes: ['read', 'watchlists'] }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? 'Could not create a code.');
      setQuickCode(j.token);
      setQuickCopied(false);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copyQuick() {
    if (!quick) return;
    try {
      await navigator.clipboard.writeText(quick);
      setQuickCopied(true);
    } catch {
      setErr('Copying was blocked. Select the text in the box and copy it by hand.');
    }
  }

  async function copy() {
    if (!script) return;
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
    } catch {
      setErr('Copying was blocked. Select the text in the box and copy it by hand.');
    }
  }

  async function revoke(id: string) {
    if (!confirm('Switch off this code? A widget using it will stop updating.')) return;
    await fetch(`/api/widget/codes?id=${id}`, { method: 'DELETE' });
    router.refresh();
  }

  return (
    <>
      <Panel title="Set it up">
        <ol className="list-decimal pl-5 space-y-2 text-sm text-ink-2">
          <li>Install <b className="text-ink font-medium">Scriptable</b> from the App Store (free).</li>
          <li>Open this page on your iPhone, tap <b className="text-ink font-medium">Create widget script</b>, then <b className="text-ink font-medium">Copy</b>.</li>
          <li>In Scriptable, tap <b className="text-ink font-medium">+</b>, paste, and name the script (for example &ldquo;Desk&rdquo;). Tap the play button once to check it shows the figures.</li>
          <li>On the home screen, press and hold, tap <b className="text-ink font-medium">Edit</b> then <b className="text-ink font-medium">Add widget</b>, pick <b className="text-ink font-medium">Scriptable</b> and a size (medium suits it best; an iPad also has extra large).</li>
          <li>Press and hold the new widget, tap <b className="text-ink font-medium">Edit widget</b>, and choose the script under <b className="text-ink font-medium">Script</b>.</li>
          <li>On an iPad signed in to the same iCloud account, the script appears in Scriptable by itself: just add the widget there too.</li>
        </ol>
        <div className="mt-4 space-y-3">
          {!script ? (
            <button onClick={create} disabled={busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
              Create widget script
            </button>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <button onClick={copy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium">{copied ? 'Copied' : 'Copy'}</button>
                <span className="text-xs text-muted">The script holds your personal access code. Don&apos;t share it; it is shown only this once.</span>
              </div>
              <textarea readOnly value={script} rows={6} className="field-input w-full px-2.5 py-2 text-xs font-mono" onFocus={(e) => e.currentTarget.select()} aria-label="Widget script" />
            </>
          )}
          {err && <p className="text-sm text-bad">{err}</p>}
        </div>
      </Panel>

      <Panel title="Quick add to watchlist" aside="Siri, share sheet, or a home-screen button">
        <p className="text-sm text-ink-2 mb-3">
          Heard about a company? Add it to a watchlist in a few taps: say “Hey Siri, add to watchlist”, share a headline or link from Safari, X or the FT, or tap a home-screen button. It searches, you pick the company and the list (your last one comes first), optionally a tag, and it’s on the Desk.
        </p>
        <ol className="list-decimal pl-5 space-y-2 text-sm text-ink-2">
          <li>On your iPhone, tap <b className="text-ink font-medium">Create quick-add script</b>, then <b className="text-ink font-medium">Copy</b>.</li>
          <li>In Scriptable, tap <b className="text-ink font-medium">+</b>, paste, and name it exactly <b className="text-ink font-medium">Add to watchlist</b> (that name is what you say to Siri). Tap play once to try it.</li>
          <li>
            Tap the script’s settings (the slider icon), turn on <b className="text-ink font-medium">Share Sheet Inputs</b> and tick <b className="text-ink font-medium">Text</b> and <b className="text-ink font-medium">URLs</b>. It now shows under <i>Run Script</i> when you tap Share.
          </li>
          <li>Optional: add a small Scriptable widget to the home screen and choose this script; tapping it starts the quick add.</li>
          <li>Optional, iPhone 15 Pro and later: Settings → Action Button → Shortcut → Scriptable “Run Script” → Add to watchlist.</li>
        </ol>
        <div className="mt-4 space-y-3">
          {!quick ? (
            <button onClick={createQuick} disabled={busy} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-50">
              Create quick-add script
            </button>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <button onClick={copyQuick} className="px-4 py-2 rounded bg-ink text-paper text-sm font-medium">{quickCopied ? 'Copied' : 'Copy'}</button>
                <span className="text-xs text-muted">Its code can search and add to watchlists, never remove anything. Shown only this once.</span>
              </div>
              <textarea readOnly value={quick} rows={6} className="field-input w-full px-2.5 py-2 text-xs font-mono" onFocus={(e) => e.currentTarget.select()} aria-label="Quick-add script" />
              <details className="text-sm text-ink-2" onToggle={() => setQuickCopied(false)}>
                <summary className="cursor-pointer text-link">Use one button for more than one Desk</summary>
                <div className="mt-2 space-y-2">
                  <p>
                    Paste the quick-add script you made on another Desk. This script then offers that Desk’s watchlists too, by name, in the same list. It stays on your phone: neither Desk learns about the other.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input value={thisName} onChange={(e) => { setThisName(e.target.value); setQuickCopied(false); }} maxLength={30} placeholder="Name for this Desk" className="field-input px-2.5 py-1.5 text-sm" aria-label="Name for this Desk" />
                    <input value={other.name} onChange={(e) => { setOther((o) => ({ ...o, name: e.target.value })); setQuickCopied(false); }} maxLength={30} placeholder="Name for the other Desk" className="field-input px-2.5 py-1.5 text-sm" aria-label="Name for the other Desk" />
                  </div>
                  <textarea value={other.text} onChange={(e) => { setOther((o) => ({ ...o, text: e.target.value })); setQuickCopied(false); }} rows={3} placeholder="Paste the other Desk’s quick-add script" className="field-input w-full px-2.5 py-2 text-xs font-mono" aria-label="Other Desk’s quick-add script" />
                  {otherError && <p className="text-bad">{otherError}</p>}
                  {otherDesk && <p className="text-good">Added {otherDesk.name}. Copy the script above again and replace the one in Scriptable.</p>}
                </div>
              </details>
            </>
          )}
        </div>
      </Panel>

      <Panel title="On your Mac: a Chrome bookmark" aside="Uses your normal Desk sign-in">
        <p className="text-sm text-ink-2 mb-3">
          Reading about a company in Chrome? Click the bookmark: a small window opens with the companies from the page already found. Pick one, the list and a tag, and it’s added. Select a name on the page first to search just that; click it on a blank tab to type one.
        </p>
        <ol className="list-decimal pl-5 space-y-2 text-sm text-ink-2">
          <li>
            Show the bookmarks bar if it’s hidden: <b className="text-ink font-medium">⌘ Shift B</b>.
          </li>
          <li>
            Drag this button onto the bookmarks bar:{' '}
            <a ref={bookmark} href="#" onClick={(e) => e.preventDefault()} className="inline-block align-middle ml-1 px-3 py-1 rounded-full border border-accent text-ink font-medium cursor-grab" title="Drag me to your bookmarks bar">
              ＋ Watchlist
            </a>
          </li>
          <li>Try it on any article about a company.</li>
        </ol>
      </Panel>

      <Panel title="Your access codes">
        {codes.length ? (
          <ul className="divide-y divide-rule text-sm">
            {codes.map((c) => (
              <li key={c.id} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="text-ink">{c.label}</span>
                <span className="text-xs text-muted">{(c.scopes ?? 'read').includes('watchlists') ? 'performance feed + add to watchlists' : 'performance feed only'}</span>
                <span className="text-xs text-muted">created {when(c.created_at)} · {c.last_used_at ? `last used ${when(c.last_used_at)}` : 'not used yet'}</span>
                <button onClick={() => revoke(c.id)} className="ml-auto text-xs text-link">Switch off</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">None yet. Widget codes open only the performance feed; quick-add codes can also add to watchlists. Switch any off here at any time.</p>
        )}
      </Panel>
    </>
  );
}
