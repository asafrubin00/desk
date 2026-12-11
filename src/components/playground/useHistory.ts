'use client';

// Fetches and keeps the price histories the open sketches need. Only tickers not yet loaded are asked for.

import { useEffect, useRef, useState } from 'react';
import type { Series } from '@/lib/calc/backtest';

export interface Hist extends Series {
  ticker: string;
  currency: string;
  dividends: boolean;
  source: string;
  error?: string;
}

export interface HistoryState {
  series: Record<string, Hist>;
  fx: Series | null;
  benchmarks: Record<string, Hist>;
  loading: boolean;
  error: string | null;
}

export function useHistory(tickers: string[], benchmarks: string[] | true = true): HistoryState {
  const [state, setState] = useState<HistoryState>({ series: {}, fx: null, benchmarks: {}, loading: true, error: null });
  const asked = useRef(new Set<string>());
  const started = useRef(false);
  const key = [...new Set(tickers.map((t) => t.toUpperCase()))].sort().join(',');

  useEffect(() => {
    const want = key ? key.split(',') : [];
    const askedSet = asked.current;
    const missing = want.filter((t) => !askedSet.has(t));
    const first = !started.current;
    if (!missing.length && !first) return;
    started.current = true;
    missing.forEach((t) => askedSet.add(t));
    let fired = false;
    const timer = setTimeout(async () => {
      fired = true;
      setState((s) => ({ ...s, loading: true }));
      try {
        const res = await fetch('/api/sketches/history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tickers: missing, benchmarks: first ? benchmarks : false }) });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error ?? 'Could not load prices.');
        setState((s) => ({
          series: { ...s.series, ...(j.series ?? {}) },
          fx: j.fx ?? s.fx,
          benchmarks: j.benchmarks ?? s.benchmarks,
          loading: false,
          error: null,
        }));
      } catch (e) {
        missing.forEach((t) => askedSet.delete(t));
        if (first) started.current = false;
        setState((s) => ({ ...s, loading: false, error: (e as Error).message }));
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      // Cancelled before it ran (the list changed quickly): ask again next time.
      if (!fired) {
        missing.forEach((t) => askedSet.delete(t));
        if (first) started.current = false;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- benchmarks are fixed for the life of the component
  }, [key]);

  return state;
}

export const money = (ccy: 'GBP' | 'USD', n: number | null | undefined, compact = true) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '-';
  const sym = ccy === 'GBP' ? '£' : '$';
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  if (compact && a >= 1e9) return `${sign}${sym}${(a / 1e9).toFixed(2)}bn`;
  if (compact && a >= 1e6) return `${sign}${sym}${(a / 1e6).toFixed(2)}m`;
  if (compact && a >= 1e4) return `${sign}${sym}${(a / 1e3).toFixed(0)}k`;
  return `${sign}${sym}${Math.round(a).toLocaleString('en-GB')}`;
};
export const signedMoney = (ccy: 'GBP' | 'USD', n: number | null | undefined) => (n && n > 0 ? '+' : '') + money(ccy, n);
