'use client';

// "Ask the Desk": a chat that lives on every page. It knows our portfolio, plans and
// watchlists, and the company on screen, and can search the web. The conversation stays
// while you move around the Desk, until you clear it or reload.

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { SEARCHING } from '@/lib/ask';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

const tickerFrom = (path: string) => {
  const m = path.match(/^\/companies\/([^/?#]+)$/);
  return m && m[1] !== 'compare' ? decodeURIComponent(m[1]).toUpperCase() : null;
};

const SUGGESTIONS = ['What reports this week, and what are my plans for them?', 'How is my portfolio doing against the S&P 500?', 'Which of our holdings is furthest below cost?'];

export function AskPanel() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [ticker, setTicker] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pageTicker = tickerFrom(path);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [msgs, status]);

  const send = useCallback(
    async (text: string, opts: { ticker?: string | null; brief?: boolean; fresh?: boolean } = {}) => {
      const q = text.trim();
      if (!q || busy) return;
      const about = opts.ticker !== undefined ? opts.ticker : pageTicker;
      setTicker(about);
      const history: Msg[] = [...(opts.fresh ? [] : msgs), { role: 'user', content: q }];
      setMsgs([...history, { role: 'assistant', content: '' }]);
      setInput('');
      setBusy(true);
      setStatus('Thinking…');
      const ac = new AbortController();
      ctl.current = ac;
      let answer = '';
      try {
        const res = await fetch('/api/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history, ticker: about, brief: !!opts.brief }),
          signal: ac.signal,
        });
        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => null);
          throw new Error(j?.error ?? (res.status === 401 ? "You've been signed out. Reload and sign in again." : `Couldn't get an answer (error ${res.status}).`));
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          let chunk = dec.decode(value, { stream: true });
          if (chunk.includes(SEARCHING)) {
            setStatus('Searching the web…');
            chunk = chunk.split(SEARCHING).join('');
          }
          if (chunk) {
            answer += chunk;
            setStatus(null);
            setMsgs((m) => [...m.slice(0, -1), { role: 'assistant', content: answer }]);
          }
        }
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setMsgs((m) => [...m.slice(0, -1), { role: 'assistant', content: `${answer}${answer ? '\n\n' : ''}_${(e as Error).message}_` }]);
      } finally {
        setBusy(false);
        setStatus(null);
        ctl.current = null;
      }
    },
    [busy, msgs, pageTicker],
  );

  // "Catch me up" and other buttons around the Desk.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ prompt: string; ticker: string | null; brief: boolean }>).detail;
      setOpen(true);
      void send(d.prompt, { ticker: d.ticker, brief: d.brief });
    };
    window.addEventListener('desk:ask', on);
    return () => window.removeEventListener('desk:ask', on);
  }, [send]);

  useEffect(() => {
    if (open) box.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);

  return (
    <>
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed z-40 bottom-5 right-5 rounded-full border border-ai-rule bg-ai-bg text-ai shadow-xl px-4 py-2.5 text-sm font-medium hover:brightness-125"
          aria-label="Ask the Desk"
        >
          ✦ Ask{msgs.length ? ' · chat open' : ''}
        </button>
      )}
      {open && (
        <section
          role="dialog"
          aria-label="Ask the Desk"
          className="fixed z-50 inset-x-2 bottom-2 top-16 sm:inset-auto sm:bottom-5 sm:right-5 sm:w-[30rem] sm:h-[min(42rem,calc(100vh-6rem))] flex flex-col rounded-xl border border-ai-rule bg-card shadow-2xl"
        >
          <header className="flex items-center gap-3 px-4 py-3 border-b border-rule">
            <span className="text-ai">✦</span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink">Ask the Desk</p>
              <p className="text-[11px] text-muted truncate">
                Knows our portfolio, plans and watchlists{(ticker ?? pageTicker) ? `, and ${ticker ?? pageTicker}` : ''}. Searches the web for news.
              </p>
            </div>
            <div className="ml-auto flex items-center gap-3 text-xs">
              {msgs.length > 0 && (
                <button onClick={() => { ctl.current?.abort(); setMsgs([]); setTicker(null); }} className="text-muted hover:text-ink">Clear</button>
              )}
              <button onClick={() => setOpen(false)} className="text-muted hover:text-ink text-lg leading-none" aria-label="Close">×</button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 text-sm">
            {msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-ink-2">Ask anything about our holdings, a company or the markets.</p>
                <div className="flex flex-col items-start gap-2">
                  {pageTicker && (
                    <button onClick={() => send(`Catch me up on ${pageTicker}.`, { ticker: pageTicker, brief: true })} className="text-left text-xs rounded-full border border-ai-rule text-ai px-3 py-1.5 hover:bg-ai-bg">
                      Catch me up on {pageTicker}
                    </button>
                  )}
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => send(s)} className="text-left text-xs rounded-full border border-rule-strong text-ink-2 px-3 py-1.5 hover:text-ink">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === 'user' ? (
                <div key={i} className="ml-8 rounded-lg bg-rule px-3 py-2 text-ink whitespace-pre-wrap">{m.content}</div>
              ) : (
                <div key={i} className="text-ink-2 leading-relaxed space-y-2">
                  {m.content ? <Rich text={m.content} /> : null}
                </div>
              ),
            )}
            {status && <p className="text-xs text-ai animate-pulse">{status}</p>}
            <div ref={end} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="border-t border-rule p-3 flex gap-2 items-end"
          >
            <textarea
              ref={box}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              rows={Math.min(5, Math.max(1, input.split('\n').length))}
              placeholder={msgs.length ? 'Ask a follow-up…' : 'Ask a question…'}
              className="field-input flex-1 min-w-0 px-3 py-2 text-sm resize-none"
              aria-label="Your question"
            />
            {busy ? (
              <button type="button" onClick={() => ctl.current?.abort()} className="px-3 py-2 rounded border border-rule-strong text-sm text-ink-2">Stop</button>
            ) : (
              <button type="submit" disabled={!input.trim()} className="px-3 py-2 rounded bg-ink text-paper text-sm font-medium disabled:opacity-40">Send</button>
            )}
          </form>
        </section>
      )}
    </>
  );
}

/** Just enough Markdown for answers: paragraphs, bullet lists, **bold**, _italic_ and [links](url). */
function Rich({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l) || !l.trim()))
          return (
            <ul key={i} className="list-disc pl-5 space-y-1">
              {lines.filter((l) => l.trim()).map((l, j) => <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ''))}</li>)}
            </ul>
          );
        if (/^#{1,4}\s/.test(b)) return <p key={i} className="font-medium text-ink">{inline(b.replace(/^#{1,4}\s/, ''))}</p>;
        return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>;
      })}
    </>
  );
}

function inline(s: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*]+)\*\*|_([^_]+)_/g;
  let at = 0;
  let k = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > at) out.push(s.slice(at, m.index));
    if (m[1]) out.push(<a key={k++} href={m[2]} target="_blank" rel="noreferrer" className="text-link hover:underline">{m[1]}</a>);
    else if (m[3]) out.push(<strong key={k++} className="text-ink font-medium">{m[3]}</strong>);
    else if (m[4]) out.push(<em key={k++}>{m[4]}</em>);
    at = m.index! + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}
