'use client';

import { useEffect, useRef, useState } from 'react';
import { QUESTIONS, isAnswered, type Answer, type FieldDef, type QuestionDef } from '@/lib/assessment';
import { useWs } from './context';
import { cx, SectionTitle } from '../ui';
import { date } from '../format';

function AutoTextarea({ value, onChange, rows = 3, placeholder, ariaLabel }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; ariaLabel: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      aria-label={ariaLabel}
      className="field-input w-full px-3 py-2 text-[15px] leading-relaxed text-ink resize-none"
      rows={rows}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function EvidenceList({ evidence }: { evidence: NonNullable<Answer['evidence']> }) {
  if (!evidence.length) return null;
  return (
    <ol className="mt-2 space-y-1.5 text-xs text-ink-2">
      {evidence.map((e, i) => (
        <li key={i} className="flex gap-2">
          <span className="text-muted shrink-0">[{i + 1}]</span>
          <span>
            “{e.quote}”{' '}
            <a href={e.url} target="_blank" rel="noreferrer" className="src">
              {e.sourceLabel} ↗
            </a>
            {e.verified && <span className="text-good ml-1" title="Quote found verbatim in the filing text">✓ quote verified</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function AnswerField({ def }: { def: FieldDef }) {
  const { edit, setAnswer } = useWs();
  const a = edit.answers[def.id];
  const [editingAi, setEditingAi] = useState(false);
  const empty = !a || !a.text.trim();
  const incomplete = def.required && !isAnswered(a);

  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <label className="text-[15px] font-medium text-ink">{def.label}</label>
        {incomplete && (
          <span className={cx('text-[11px] uppercase tracking-wider font-semibold shrink-0', a?.origin === 'ai' ? 'text-ai' : 'text-caution')}>
            {a?.origin === 'ai' ? 'AI draft - review' : 'Incomplete'}
          </span>
        )}
      </div>
      <p className="text-xs text-muted mb-2">{def.prompt}</p>

      {a?.origin === 'ai' && !editingAi ? (
        <div className="ai-block p-3">
          <div className="flex flex-wrap items-center gap-2 mb-2 text-[11px] text-ai">
            <span className="font-semibold uppercase tracking-wider">AI draft</span>
            <span className="text-muted">{a.updatedBy} · {date(a.updatedAt)} · not yet reviewed; does not count as an answer</span>
          </div>
          <p className="text-[15px] leading-relaxed text-ink whitespace-pre-wrap">{a.text || <em className="text-muted">The model produced no supported claims for this field.</em>}</p>
          <EvidenceList evidence={a.evidence ?? []} />
          {!!a.rejectedClaims?.length && (
            <details className="mt-2 text-xs text-muted">
              <summary className="cursor-pointer">{a.rejectedClaims.length} claim(s) discarded because their evidence could not be verified</summary>
              <ul className="mt-1 space-y-1 pl-4 list-disc">
                {a.rejectedClaims.map((r, i) => (
                  <li key={i}>
                    <s>{r.claim}</s> - {r.why}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="flex flex-wrap gap-2 mt-3 no-print">
            <button className="text-xs px-2.5 py-1 rounded bg-ai text-paper" onClick={() => setAnswer(def.id, { ...a, origin: 'ai-accepted' })} disabled={!a.text.trim()}>
              Accept as written
            </button>
            <button className="text-xs px-2.5 py-1 rounded border border-ai-rule text-ai" onClick={() => setEditingAi(true)}>
              Edit into our words
            </button>
            <button className="text-xs px-2.5 py-1 rounded border border-rule text-muted" onClick={() => setAnswer(def.id, null)}>
              Discard
            </button>
          </div>
        </div>
      ) : (
        <>
          <AutoTextarea
            ariaLabel={def.label}
            value={a?.text ?? ''}
            rows={def.rows}
            placeholder={empty ? 'Not answered.' : undefined}
            onChange={(text) => {
              if (!text.trim() && !a?.evidence?.length) return setAnswer(def.id, null);
              // Rewriting an AI draft makes it ours; the evidence stays attached so its
              // sources remain checkable.
              setAnswer(def.id, { ...(a ?? {}), text, origin: a?.origin === 'ai-accepted' ? 'ai-accepted' : 'human' });
              setEditingAi(false);
            }}
          />
          {a?.origin === 'ai-accepted' && (
            <p className="text-[11px] text-ai mt-1">Started from an AI draft, accepted by {a.updatedBy} on {date(a.updatedAt)}. Evidence below was verified against the filing.</p>
          )}
          {a?.evidence && a.evidence.length > 0 && <EvidenceList evidence={a.evidence} />}
        </>
      )}
    </div>
  );
}

export function QuestionBlock({ q, children, before }: { q: QuestionDef; children?: React.ReactNode; before?: React.ReactNode }) {
  return (
    <section className="py-8 border-t border-rule first:border-t-0">
      <SectionTitle id={`q-${q.id}`} n={q.n}>
        {q.title}
      </SectionTitle>
      {before}
      <div className="divide-y divide-rule/70">
        {q.fields.map((f) => (
          <AnswerField key={f.id} def={f} />
        ))}
      </div>
      {children}
    </section>
  );
}

export function questionById(id: string) {
  return QUESTIONS.find((q) => q.id === id)!;
}

export function AiDraftBar() {
  const { id, ds, edit, setAnswers, aiConfigured } = useWs();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [src, setSrc] = useState<{ label: string; truncated: boolean; used: number; full: number }[] | null>(null);
  // Drafting reads the sections of a US annual report (10-K); other reports have no fixed sections to find.
  if (!ds.route.supported || !ds.latestAnnualFiling?.form.startsWith('10-K')) return null;
  const fields = ['business', 'risks', 'evidence', 'unknowns', 'monitoring'];
  const emptyCount = fields.filter((f) => !edit.answers[f]?.text?.trim()).length;
  if (emptyCount === 0 && !msg) return null;

  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/assessments/${id}/ai`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'AI draft failed.');
      const incoming = Object.entries(json.answers as Record<string, Answer>);
      const kept = incoming.filter(([k]) => edit.answers[k]?.text?.trim()).length;
      const filled = incoming.length - kept;
      setAnswers((prev) => {
        const next = { ...prev };
        for (const [k, v] of incoming) if (!next[k]?.text?.trim()) next[k] = v;
        return next;
      });
      setSrc(json.source.sections);
      setMsg(
        `Drafted from ${json.source.form} filed ${json.source.filed}. Filled ${filled} empty field(s)` +
          (kept ? `; left ${kept} field(s) that already had text unchanged` : '') +
          `. ${json.rejectedCount} claim(s) were discarded because their quotes could not be verified.`,
      );
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-block px-4 py-3 text-sm no-print">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-ai font-medium">AI reading of the 10-K</span>
        <span className="text-xs text-muted flex-1 min-w-[16rem]">
          Drafts what-the-company-does, risks, evidence, open questions and monitoring items from the latest annual report. Every claim must quote the
          filing verbatim; unverifiable claims are discarded. Only empty fields are filled, and drafts count as incomplete until you accept or rewrite them.
        </span>
        <button
          onClick={run}
          disabled={busy || !aiConfigured || emptyCount === 0}
          className="text-xs px-3 py-1.5 rounded bg-ai text-paper disabled:opacity-50"
          title={!aiConfigured ? 'ANTHROPIC_API_KEY is not set on the server' : emptyCount === 0 ? 'All draftable fields already have text' : ''}
        >
          {busy ? 'Reading filing…' : 'Draft empty fields'}
        </button>
      </div>
      {msg && <p className="text-xs text-ink-2 mt-2">{msg}</p>}
      {src && (
        <p className="text-[11px] text-muted mt-1">
          Sections read: {src.map((s) => `${s.label}${s.truncated ? ` (first ${Math.round(s.used / 1000)}k of ${Math.round(s.full / 1000)}k characters)` : ''}`).join('; ')}.
        </p>
      )}
    </div>
  );
}
