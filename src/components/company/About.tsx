'use client';

// The "About" paragraph: shown if already written; otherwise written on first view from
// the annual report (about 20 seconds), then saved for everyone.

import { useEffect, useState } from 'react';
import type { AboutResult } from '@/lib/server/ai';

export function AboutText({ ticker, initial, canWrite, fallback }: { ticker: string; initial: AboutResult | null; canWrite: boolean; fallback: string | null }) {
  const [about, setAbout] = useState<AboutResult | null>(initial);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>(canWrite && !initial ? 'busy' : 'idle');
  useEffect(() => {
    if (!canWrite || initial) return;
    let live = true;
    fetch(`/api/companies/${encodeURIComponent(ticker)}/about`, { method: 'POST' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => live && (j.about ? (setAbout(j.about), setState('idle')) : setState('failed')))
      .catch(() => live && setState('failed'));
    return () => {
      live = false;
    };
  }, [ticker, canWrite, initial]);

  if (about)
    return (
      <>
        <p className="text-[15px] leading-relaxed text-ink">{about.text}</p>
        <p className="text-xs text-muted mt-2">
          Summarised from the {about.source.label}; each sentence checked against the report.{' '}
          <a className="text-link" href={about.source.url} target="_blank" rel="noreferrer">Read the original ↗</a>
        </p>
      </>
    );
  if (state === 'busy')
    return (
      <>
        {fallback && <p className="text-sm leading-relaxed text-ink-2 line-clamp-4">{fallback}</p>}
        <p className="text-xs text-muted mt-2 animate-pulse">Writing a plain summary from the annual report. This takes about 20 seconds, once.</p>
      </>
    );
  return fallback ? (
    <>
      <p className="text-sm leading-relaxed text-ink-2 line-clamp-6">{fallback}</p>
      <p className="text-xs text-muted mt-2">Company description from Nasdaq.com.</p>
    </>
  ) : (
    <p className="text-sm text-muted">No description available.</p>
  );
}
