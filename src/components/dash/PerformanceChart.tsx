'use client';

import { useMemo } from 'react';
import { LineChart } from './LineChart';
import { Move, pctS } from './bits';
import { ClipNote, RangeBar, resolveRange, useRange, type Preset } from './RangePicker';

type Pt = { date: string; portfolio: number; sp500: number | null };

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** Our return vs the S&P 500 over a period the reader picks. Paths arrive cumulative from day one and are re-based here. */
export function PerformanceChart({ chart, startDate, startLabel }: { chart: Pt[]; startDate: string; startLabel: string }) {
  const min = chart[0]?.date ?? startDate;
  const end = chart.at(-1)?.date ?? startDate;
  const presets: Preset[] = [
    { id: 'start', label: startLabel, from: startDate },
    { id: 'all', label: 'Since inception', from: null },
    { id: '3m', label: '3 months', from: shift(end, -91) },
    { id: '1m', label: '1 month', from: shift(end, -30) },
    { id: '1w', label: '1 week', from: shift(end, -7) },
  ];
  const [picked, setPicked] = useRange('start');
  const w = resolveRange(picked, presets, min, end, 'start');

  const { ours, sp, ourRet, spRet } = useMemo(() => {
    if (!chart.length) return { ours: [], sp: [], ourRet: null, spRet: null };
    // Measured from the last close before the period starts, the same way the headline numbers are.
    const base = [...chart].reverse().find((p) => p.date < w.from) ?? chart[0];
    const window = chart.filter((p) => p.date >= base.date && p.date <= w.to);
    const ours = window.map((p) => ({ date: p.date, value: (1 + p.portfolio) / (1 + base.portfolio) - 1 }));
    const sp = base.sp500 === null ? [] : window.filter((p) => p.sp500 !== null).map((p) => ({ date: p.date, value: (1 + p.sp500!) / (1 + base.sp500!) - 1 }));
    return { ours, sp, ourRet: ours.at(-1)?.value ?? null, spRet: sp.at(-1)?.value ?? null };
  }, [chart, w.from, w.to]);

  const diff = ourRet !== null && spRet !== null ? ourRet - spRet : null;
  return (
    <div>
      <RangeBar presets={presets} picked={picked} onPick={setPicked} min={min} max={end} className="mb-4" />
      <div className="flex flex-wrap gap-x-10 gap-y-2 mb-3">
        <div>
          <div className="text-xs text-muted">Portfolio</div>
          <Move v={ourRet} className="font-serif text-3xl">{pctS(ourRet)}</Move>
        </div>
        <div>
          <div className="text-xs text-muted">S&amp;P 500</div>
          <Move v={spRet} className="font-serif text-3xl">{pctS(spRet)}</Move>
        </div>
        {diff !== null && (
          <p className="text-sm text-ink-2 self-end pb-1 max-w-sm">
            {Math.abs(diff) < 0.0005 ? 'In line with the S&P 500.' : `${diff > 0 ? '+' : '−'}${(Math.abs(diff) * 100).toFixed(1)} pts vs S&P 500`}
          </p>
        )}
      </div>
      <LineChart
        ariaLabel="Portfolio return against the S&P 500"
        series={[
          { id: 'us', label: 'Portfolio (net of fees)', points: ours, slot: 1 },
          { id: 'sp', label: 'S&P 500 (price return)', points: sp, slot: 2 },
        ]}
      />
      <ClipNote w={w} />
    </div>
  );
}
