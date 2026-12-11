'use client';

// The right side of the Playground: what the sketch would have done, in pounds or dollars.

import { useMemo } from 'react';
import { AllocationDonut } from '@/components/dash/AllocationDonut';
import { LineChart } from '@/components/dash/LineChart';
import { day, Move, pctS } from '@/components/dash/bits';
import { backtest, type BacktestResult } from '@/lib/calc/backtest';
import type { SketchData } from '@/lib/sketch';
import { money, signedMoney, type HistoryState } from './useHistory';

type Ccy = 'GBP' | 'USD';

export function runSketch(data: SketchData, h: HistoryState, currency: Ccy): BacktestResult | null {
  if (!h.fx) return null;
  return backtest({
    positions: data.positions.map((p) => ({ id: p.id, ticker: p.ticker.toUpperCase(), weight: p.weight })),
    series: h.series,
    fx: h.fx,
    benchmarks: h.benchmarks,
    start: data.start,
    rebalance: data.rebalance,
    amount: data.amount,
    amountCurrency: data.amountCurrency,
    currency,
  });
}

function Stat({ label, children, sub, hint }: { label: string; children: React.ReactNode; sub?: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-rule bg-paper/40 px-4 py-3 min-w-0" title={hint}>
      <div className="text-xs text-muted">{label}</div>
      <div className="font-serif text-2xl text-ink num truncate mt-0.5">{children}</div>
      {sub && <div className="text-xs mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

export function Results({ data, history, currency, compare }: { data: SketchData; history: HistoryState; currency: Ccy; compare: { name: string; data: SketchData } | null }) {
  const r = useMemo(() => runSketch(data, history, currency), [data, history, currency]);
  const other = useMemo(() => (compare ? runSketch({ ...compare.data, start: data.start, amount: data.amount, amountCurrency: data.amountCurrency }, history, currency) : null), [compare, data.start, data.amount, data.amountCurrency, history, currency]);

  if (!data.positions.length) return <Empty>Add a company or ETF on the left to see how the sketch would have done.</Empty>;
  if (!r) return <Empty>{history.error ? `Couldn’t load prices: ${history.error}` : 'Loading price history…'}</Empty>;

  const m = (v: number | null | undefined) => money(currency, v);
  const msci = r.benchStats['MSCI World'];
  const vsMsci = msci ? r.stats.totalReturn - msci.totalReturn : null;
  const series = [
    { id: 'p', label: data.name, slot: 1, points: r.dates.map((d, i) => ({ date: d, value: r.value[i] })) },
    ...r.benchmarks.map((b, i) => ({ id: b.label, label: b.label, slot: i + 2, dashed: true, points: r.dates.map((d, j) => ({ date: d, value: b.value[j] })) })),
  ];
  if (other)
    series.push({
      id: 'cmp',
      label: compare!.name,
      slot: 5,
      dashed: false,
      points: other.dates.map((d, i) => ({ date: d, value: other.value[i] })),
    });
  const byId = new Map(data.positions.map((p) => [p.id, p]));
  const contrib = [...r.contributions].sort((a, b) => b.gain - a.gain);
  const groupOf = (id: string) => data.groups.findIndex((g) => g.id === byId.get(id)?.group);
  const priceOnly = data.positions.filter((p) => history.series[p.ticker]?.dates.length && !history.series[p.ticker]?.dividends).map((p) => p.ticker);

  return (
    <div className="space-y-6 min-w-0">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Stat label={`Worth now (from ${m(r.value[0])})`} sub={<Move v={r.stats.totalReturn}>{pctS(r.stats.totalReturn)}</Move>}>
          {m(r.stats.endValue)}
        </Stat>
        <Stat label="Per year" hint="Compound yearly return over the whole period" sub={<span className="text-muted">since {day(r.start, { year: true })}</span>}>
          <Move v={r.stats.annual}>{r.stats.annual === null ? '-' : pctS(r.stats.annual)}</Move>
        </Stat>
        <Stat label="Worst drop" hint="Biggest fall from a high point to a later low" sub={<span className="text-muted">{r.stats.worstDropFrom ? `${day(r.stats.worstDropFrom, { year: true })} to ${day(r.stats.worstDropTo, { year: true })}` : 'none'}</span>}>
          <Move v={r.stats.worstDrop}>{pctS(r.stats.worstDrop)}</Move>
        </Stat>
        <Stat label="Vs MSCI World" hint="Our total return minus the benchmark's, same money, same dates" sub={msci ? <span className="text-muted">MSCI World {pctS(msci.totalReturn)}, worst {pctS(msci.worstDrop, 0)}</span> : undefined}>
          <Move v={vsMsci}>{vsMsci === null ? '-' : `${vsMsci > 0 ? '+' : ''}${(vsMsci * 100).toFixed(1).replace('-', '−')} pts`}</Move>
        </Stat>
      </div>

      <div>
        <LineChart ariaLabel="Sketch value over time against benchmarks" series={series} format={(v) => m(v)} zeroLine={false} height={300} />
        <p className="text-xs text-muted mt-1">
          {currency === 'GBP' ? 'In pounds, converted daily at ECB rates, so the pound’s moves are in the numbers.' : 'In US dollars.'} Dividends reinvested where the price source has them. Cash earns nothing. Benchmarks get the same money on the same day.
        </p>
      </div>

      <div className="space-y-8">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-2 mb-2">What helped and what hurt</h3>
          <table className="w-full text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="text-left font-medium py-1">Position</th>
                <th className="text-right font-medium py-1">Return</th>
                <th className="text-right font-medium py-1">Made / lost</th>
                <th className="text-right font-medium py-1" title="Share of the portfolio by the end, after the market moved it">Weight now</th>
              </tr>
            </thead>
            <tbody>
              {contrib.map((c) => (
                <tr key={c.id} className="border-t border-rule">
                  <td className="py-1.5">
                    <span className="inline-block w-2 h-2 rounded-full mr-2 align-middle" style={{ background: `var(--series-${groupOf(c.id) + 1})` }} aria-hidden />
                    {c.ticker}
                    {c.boughtOn && c.boughtOn > r.start && <span className="text-xs text-muted ml-1">from {c.boughtOn.slice(0, 7)}</span>}
                  </td>
                  <td className="text-right py-1.5">
                    <Move v={c.ret}>{c.ret === null ? '-' : pctS(c.ret, 0)}</Move>
                  </td>
                  <td className="text-right py-1.5">
                    <Move v={c.gain}>{c.ret === null ? '-' : signedMoney(currency, c.gain)}</Move>
                  </td>
                  <td className="text-right py-1.5 num text-ink-2">{(c.endWeight * 100).toFixed(1)}%</td>
                </tr>
              ))}
              <tr className="border-t border-rule text-muted">
                <td className="py-1.5">Cash</td>
                <td />
                <td />
                <td className="text-right py-1.5 num">{(r.cashEndWeight * 100).toFixed(1)}%</td>
              </tr>
            </tbody>
          </table>
          {(r.missing.length > 0 || priceOnly.length > 0) && (
            <ul className="text-xs mt-3 space-y-1">
              {r.missing.length > 0 && <li className="text-bad">No price history for {r.missing.join(', ')}, so treated as cash.</li>}
              {priceOnly.length > 0 && <li className="text-muted">Price only, dividends not included: {priceOnly.join(', ')}.</li>}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-2 mb-2">Mix on day one</h3>
          <AllocationDonut
            ariaLabel="Sketch allocation"
            groups={data.groups.map((g, i) => ({ id: g.id, label: g.label, color: `var(--series-${i + 1})` }))}
            slices={[
              ...data.positions.map((p) => ({ id: p.id, group: p.group, label: p.name || p.ticker, short: p.ticker.replace(/-[A-Z]{2}$/, ''), value: p.weight * data.amount })),
            ]}
            centre={{ label: 'Invested', value: money(data.amountCurrency, data.amount), sub: `${data.positions.length} positions` }}
            money={(v) => money(data.amountCurrency, v)}
            details={(id) => {
              const p = byId.get(id);
              const c = r.contributions.find((x) => x.id === id);
              return p ? (
                <div className="text-sm space-y-1">
                  <div className="font-serif text-xl text-ink">{p.name}</div>
                  <div className="text-muted">{p.ticker} · {(p.weight * 100).toFixed(1)}% on day one</div>
                  {c && c.ret !== null && (
                    <div>
                      <Move v={c.ret}>{pctS(c.ret, 0)}</Move> · <Move v={c.gain}>{signedMoney(currency, c.gain)}</Move> · now {(c.endWeight * 100).toFixed(1)}% of the portfolio
                    </div>
                  )}
                  <a className="text-link inline-block mt-2" href={`/companies/${encodeURIComponent(p.ticker)}`}>
                    Open company page →
                  </a>
                </div>
              ) : null;
            }}
          />
        </div>
      </div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-dashed border-rule-strong px-6 py-16 text-center text-sm text-muted">{children}</div>;
}
