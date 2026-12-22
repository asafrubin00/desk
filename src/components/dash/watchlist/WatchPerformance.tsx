'use client';

// A watchlist as if it were a portfolio: equal amounts in each company on the first day,
// held, against a benchmark of your choice.

import { useMemo, useState } from 'react';
import { LineChart } from '../LineChart';
import { day, Move, pctS } from '../bits';
import { ClipNote, RangeBar, resolveRange, useRange, type Preset } from '../RangePicker';
import { backtest } from '@/lib/calc/backtest';
import { useHistory } from '@/components/playground/useHistory';
import type { CompanyRow } from '@/lib/server/companies';

const BENCH = ['S&P 500', 'Nasdaq 100', 'FTSE 100'] as const;
const FIRST = '2016-01-04';
const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function WatchPerformance({ slug, tickers, byTicker }: { slug: string; tickers: string[]; byTicker: Map<string, CompanyRow> }) {
  const h = useHistory(tickers, [...BENCH]);
  const [bench, setBench] = useState<(typeof BENCH)[number]>('S&P 500');
  const today = new Date().toISOString().slice(0, 10);
  const presets: Preset[] = [
    { id: '1m', label: '1M', from: shift(today, -30) },
    { id: '3m', label: '3M', from: shift(today, -91) },
    { id: 'ytd', label: 'YTD', from: `${today.slice(0, 4)}-01-01` },
    { id: '1y', label: '1Y', from: shift(today, -365) },
    { id: '3y', label: '3Y', from: shift(today, -3 * 365) },
    { id: '5y', label: '5Y', from: shift(today, -5 * 365) },
  ];
  const [picked, setPicked] = useRange('1y', `perf-${slug}`);
  const w = resolveRange(picked, presets, FIRST, today, '1y');

  const r = useMemo(() => {
    if (!h.fx || !tickers.length) return null;
    return backtest({
      positions: tickers.map((t) => ({ id: t, ticker: t, weight: 1 / tickers.length })),
      series: h.series,
      fx: h.fx,
      benchmarks: { [bench]: h.benchmarks[bench] },
      start: w.from,
      end: w.to,
      rebalance: 'none',
      amount: 10_000,
      amountCurrency: 'USD',
      currency: 'USD',
    });
  }, [h, tickers, bench, w.from, w.to]);

  if (!tickers.length) return <p className="text-sm text-muted py-8 text-center">Add companies to see how the list would have done.</p>;
  const ret = (v: number[]) => v.map((x) => x / v[0] - 1);
  const ours = r ? ret(r.value) : [];
  const b = r?.benchmarks[0];
  const bret = b ? ret(b.value) : [];
  const total = ours.at(-1) ?? null;
  const btotal = bret.at(-1) ?? null;
  const gap = total !== null && btotal !== null ? total - btotal : null;
  const contrib = r ? [...r.contributions].filter((c) => c.ret !== null).sort((a, b2) => (b2.ret ?? 0) - (a.ret ?? 0)) : [];
  const nameOf = (t: string) => byTicker.get(t)?.name ?? t;

  return (
    <div className="px-4 py-4 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <RangeBar presets={presets} picked={picked} onPick={setPicked} min={FIRST} max={today} look="compact" />
        <label className="ml-auto text-xs text-muted flex items-center gap-1.5">
          against
          <select className="field-input text-xs px-2 py-1" value={bench} onChange={(e) => setBench(e.target.value as (typeof BENCH)[number])} aria-label="Benchmark">
            {BENCH.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>

      {!r ? (
        <p className="text-sm text-muted py-12 text-center">{h.error ? `Couldn’t load prices: ${h.error}` : h.loading ? 'Loading price history…' : 'Not enough price history for that window.'}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-10 gap-y-2">
            <div>
              <div className="text-xs text-muted">This list</div>
              <Move v={total} className="font-serif text-3xl">{pctS(total)}</Move>
            </div>
            <div>
              <div className="text-xs text-muted">{bench}</div>
              <Move v={btotal} className="font-serif text-3xl">{pctS(btotal)}</Move>
            </div>
            <div className="self-end pb-1 text-sm">
              <Move v={gap}>{gap === null ? '-' : `${gap > 0 ? '+' : ''}${(gap * 100).toFixed(1).replace('-', '−')} pts`}</Move> <span className="text-muted">vs {bench}</span>
            </div>
            <div className="self-end pb-1 text-sm text-muted">
              Worst drop <Move v={r.stats.worstDrop}>{pctS(r.stats.worstDrop)}</Move>
              {r.stats.worstDropFrom && ` (${day(r.stats.worstDropFrom, { year: true })} to ${day(r.stats.worstDropTo, { year: true })})`}
            </div>
          </div>
          <LineChart
            ariaLabel={`Watchlist return against the ${bench}`}
            height={260}
            series={[
              { id: 'w', label: 'This list (equal weight)', slot: 1, points: r.dates.map((d, i) => ({ date: d, value: ours[i] })) },
              ...(b ? [{ id: 'b', label: bench, slot: 2, dashed: true, points: r.dates.map((d, i) => ({ date: d, value: bret[i] })) }] : []),
            ]}
          />
          <ClipNote w={w} />
          {contrib.length > 1 && (
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-1 text-sm">
              {(
                [
                  ['Helped most', contrib.filter((c) => (c.ret ?? 0) > 0).slice(0, 3)],
                  ['Hurt most', contrib.filter((c) => (c.ret ?? 0) < 0).slice(-3).reverse()],
                ] as const
              ).filter(([, list]) => list.length).map(([label, list]) => (
                <div key={label}>
                  <div className="text-xs text-muted mb-1">{label}</div>
                  {list.map((c) => (
                    <div key={c.id} className="flex justify-between gap-3">
                      <span className="truncate">
                        {nameOf(c.ticker)} <span className="text-xs text-muted">{c.ticker}</span>
                      </span>
                      <Move v={c.ret}>{pctS(c.ret, 0)}</Move>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">
            Equal weight: the same amount goes into each company on the first day and is held, so a small company counts as much as a giant. Companies that listed later join on their first trading day.
            {r.missing.length > 0 && ` No price history for ${r.missing.join(', ')}, so left out.`} Returns include dividends where the price source has them. Benchmarks are tracked through funds (SPY, QQQ, and iShares ISF for the FTSE 100, converted to US dollars).
          </p>
        </>
      )}
    </div>
  );
}
