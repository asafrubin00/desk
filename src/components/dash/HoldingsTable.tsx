'use client';

import { Fragment, useState } from 'react';
import Link from 'next/link';
import type { HoldingView } from '@/lib/server/books';
import { analystUrl, day, money, Move, pct0, pctS, Pill, TargetBar, when } from './bits';
import { NotesEditor } from './NotesEditor';
import { SourceLink } from './SourceLink';
import { AllocationDonut, ViewToggle } from './AllocationDonut';
import { useUrlParam } from './useUrlParam';

type SortKey = 'default' | 'value' | 'gainPct' | 'day' | 'gap' | 'earnings';

export function HoldingsTable({ holdings, total, currency, editable }: { holdings: HoldingView[]; total: number; currency: string; editable: boolean }) {
  const m = (n: number | null | undefined, d = 0) => money(n, currency, d);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('default');
  const sorted = (rows: HoldingView[]) => {
    const r = [...rows];
    const by: Record<SortKey, (h: HoldingView) => number> = {
      default: () => 0,
      value: (h) => -(h.value ?? 0),
      gainPct: (h) => -(h.gainPct ?? -9),
      day: (h) => -(h.dayChangePct ?? -9),
      gap: (h) => (h.gap ?? 0),
      earnings: (h) => (h.earnings ? Date.parse(h.earnings.date) : Infinity),
    };
    return sort === 'default' ? r : r.sort((a, b) => by[sort](a) - by[sort](b));
  };
  const groups: { id: string; label: string; blurb: string; rows: HoldingView[] }[] = [
    { id: 'core', label: 'Core', blurb: 'Buy and hold', rows: sorted(holdings.filter((h) => h.bucket === 'core')) },
    { id: 'opportunistic', label: 'Opportunistic', blurb: 'Shorter-term ideas, each with a written sell trigger', rows: sorted(holdings.filter((h) => h.bucket === 'opportunistic')) },
  ].filter((g) => g.rows.length);

  return (
    <div className="overflow-x-auto -mx-5">
      <table className="w-full text-sm min-w-[1100px]">
        <thead className="text-xs text-muted border-b border-rule">
          <tr>
            <Th sort={sort} setSort={setSort} className="pl-5">Holding</Th>
            <Th sort={sort} setSort={setSort} className="text-right">Shares</Th>
            <Th sort={sort} setSort={setSort} className="text-right">Avg cost</Th>
            <Th sort={sort} setSort={setSort} className="text-right">Price</Th>
            <Th sort={sort} setSort={setSort} k="value" className="text-right">Value</Th>
            <Th sort={sort} setSort={setSort} k="gainPct" className="text-right">P/L</Th>
            <Th sort={sort} setSort={setSort} k="day" className="text-right">Day</Th>
            <Th sort={sort} setSort={setSort} k="gap">Weight vs target</Th>
            <Th sort={sort} setSort={setSort} k="earnings">Next results</Th>
            <Th sort={sort} setSort={setSort}>Consensus</Th>
            <Th sort={sort} setSort={setSort} className="pr-5">Status</Th>
          </tr>
        </thead>
        {groups.map((g) => {
          const v = g.rows.reduce((a, h) => a + (h.value ?? 0), 0);
          const c = g.rows.reduce((a, h) => a + h.cost, 0);
          return (
            <tbody key={g.id} className="border-b border-rule">
              <tr className="bg-paper/60">
                <td colSpan={4} className="pl-5 px-3 py-2">
                  <span className="font-medium text-ink">{g.label}</span> <span className="text-xs text-muted ml-2">{g.blurb}</span>
                </td>
                <td className="px-3 py-2 text-right num font-medium">{m(v)}</td>
                <td className="px-3 py-2 text-right">
                  <Move v={v - c}>{pctS(c > 0 ? v / c - 1 : null)}</Move>
                </td>
                <td colSpan={5} className="px-3 py-2 text-xs text-muted">{pct0(total > 0 ? v / total : null)} of invested capital</td>
              </tr>
              {g.rows.map((h) => {
                const isOpen = open === h.ticker;
                const upside = h.analyst?.target && h.nativePrice ? h.analyst.target / h.nativePrice - 1 : null;
                const status = h.alerts.find((a) => a.kind !== 'stale');
                return (
                  <Fragment key={h.ticker}>
                    <tr
                      className={`border-t border-rule cursor-pointer hover:bg-paper/70 ${isOpen ? 'bg-paper/70' : ''}`}
                      onClick={() => setOpen(isOpen ? null : h.ticker)}
                      aria-expanded={isOpen}
                    >
                      <td className="pl-5 px-3 py-2.5 min-w-[15rem]">
                        <div className="flex items-center gap-2">
                          <span className="text-muted text-xs w-3">{isOpen ? '▾' : '▸'}</span>
                          <div>
                            <div className="text-ink font-medium">
                              <Link href={`/companies/${encodeURIComponent(h.ticker)}`} onClick={(e) => e.stopPropagation()} className="hover:underline underline-offset-4">{h.name}</Link>{' '}
                              <span className="text-xs text-muted font-normal ml-1">{h.ticker}</span>
                            </div>
                            <div className="text-xs text-muted truncate max-w-[22rem]">{h.what}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right num">{h.qty.toLocaleString('en-US')}</td>
                      <td className="px-3 py-2.5 text-right num text-ink-2">{m(h.avgCost, 2)}</td>
                      <td className="px-3 py-2.5 text-right num">{m(h.price, 2)}</td>
                      <td className="px-3 py-2.5 text-right num font-medium">{m(h.value)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <Move v={h.gain}>{m(h.gain)}</Move>
                        <Move v={h.gainPct} className="text-xs ml-1.5">{pctS(h.gainPct)}</Move>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Move v={h.dayChangePct}>{pctS(h.dayChangePct)}</Move>
                      </td>
                      <td className="px-3 py-2.5 w-44">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="num text-ink">{pct0(h.weight)}</span>
                          <span className="text-muted">{h.target > 0 ? `target ${pct0(h.target)}` : 'no target'}</span>
                        </div>
                        {h.target > 0 && <TargetBar value={h.weight ?? 0} target={h.target} max={h.target * 2} />}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {h.earnings ? (
                          <>
                            <div className="text-ink">{day(h.earnings.date)}</div>
                            <div className="text-xs text-muted">
                              {when(h.earnings.date)}
                              {!h.earnings.confirmed && ' · est.'}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-muted">{h.reports ? '-' : 'n/a (ETF)'}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {h.analyst?.consensus ? (
                          <>
                            <div className="text-ink">
                              <SourceLink href={analystUrl(h.ticker)} title="Open the ratings on Nasdaq.com">{h.analyst.consensus}</SourceLink>
                            </div>
                            <div className="text-xs text-muted" title="Average 12-month analyst price target">
                              {h.analyst.target ? <>target {money(h.analyst.target, 'USD')} ({pctS(upside, 0)})</> : 'no price target'}
                            </div>
                          </>
                        ) : (
                          <span className="text-xs text-muted">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 pr-5">
                        {status ? <Pill tone={status.kind === 'drop' ? 'bad' : 'caution'}>{status.kind === 'drop' ? 'well below cost' : 'above target'}</Pill> : <Pill tone="good">OK</Pill>}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-paper/70">
                        <td colSpan={11} className="pl-12 pr-5 pb-5 pt-1">
                          {editing === h.ticker ? (
                            <NotesEditor holding={h} onClose={() => setEditing(null)} />
                          ) : (
                            <>
                              <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-5 text-sm">
                                <Block title="Thesis">{h.why || <span className="text-muted">Not written yet.</span>}</Block>
                                <Block title="Sell trigger">{h.trigger || <span className="text-muted">None.</span>}</Block>
                                <Block title="Key data">{h.watch || <span className="text-muted">-</span>}</Block>
                                <Block title="Action">{h.plan || <span className="text-muted">-</span>}</Block>
                              </div>
                              {editable && (
                                <button onClick={(e) => { e.stopPropagation(); setEditing(h.ticker); }} className="mt-3 text-xs text-link">
                                  Edit notes, bucket and target →
                                </button>
                              )}
                            </>
                          )}
                          <div className="flex flex-wrap gap-x-8 gap-y-1 mt-4 text-xs text-muted">
                            <span>Cost {m(h.cost, 2)} (incl. {m(h.fees, 2)} trading costs)</span>
                            <span>Dividends {m(h.dividends, 2)}</span>
                            {h.analyst?.buy !== null && h.analyst?.buy !== undefined && (
                              <span>
                                Analysts: {h.analyst.buy} buy · {h.analyst.hold} hold · {h.analyst.sell} sell · targets {money(h.analyst.targetLow, 'USD')}–{money(h.analyst.targetHigh, 'USD')}
                              </span>
                            )}
                            <span>
                              Price: {h.priceSource}
                              {h.lastAt ? `, ${new Date(h.lastAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}
                            </span>
                            <Link className="text-link" href={`/companies?q=${encodeURIComponent(h.ticker)}`} onClick={(e) => e.stopPropagation()}>
                              View in Companies →
                            </Link>
                          </div>
                          {h.alerts.map((a) => (
                            <p key={a.kind} className={`mt-3 text-sm ${a.kind === 'drop' ? 'text-bad' : 'text-caution'}`}>
                              {a.text}
                            </p>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function Stat({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted">{k}</div>
      <div className="text-ink num">{children}</div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted mb-1">{title}</div>
      <div className="text-ink leading-relaxed">{children}</div>
    </div>
  );
}

function Th({ k, children, className = '', sort, setSort }: { k?: SortKey; children: React.ReactNode; className?: string; sort: SortKey; setSort: (k: SortKey) => void }) {
  return (
    <th className={`px-3 py-2 font-medium text-left whitespace-nowrap ${className}`}>
      {k ? (
        <button className={`hover:text-ink ${sort === k ? 'text-ink underline underline-offset-4' : ''}`} onClick={() => setSort(sort === k ? 'default' : k)}>
          {children}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/** Holdings as a table or as the allocation chart, switched by ?view=chart. */
export function Holdings({ holdings, total, currency, editable = true }: { holdings: HoldingView[]; total: number; currency: string; editable?: boolean }) {
  const m = (n: number | null | undefined, d = 0) => money(n, currency, d);
  const [rawView, setView] = useUrlParam('view', 'table');
  const view = rawView === 'chart' ? 'chart' : 'table';
  const [sizeBy, setSizeBy] = useState<'value' | 'target'>('value');
  const priced = holdings.filter((h) => h.value !== null);
  const byTicker = new Map(holdings.map((h) => [h.ticker, h]));
  const totalTarget = holdings.reduce((a, h) => a + h.target, 0);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-3 -mt-2 mb-4">
        {view === 'chart' && (
          <div className="inline-flex items-center gap-1 text-xs text-muted">
            Size by
            {(['value', 'target'] as const).map((k) => (
              <button key={k} onClick={() => setSizeBy(k)} className={`px-2 py-0.5 rounded ${sizeBy === k ? 'bg-paper text-ink' : 'hover:text-ink'}`}>
                {k === 'value' ? 'current value' : 'target weight'}
              </button>
            ))}
          </div>
        )}
        <ViewToggle view={view} onChange={(v) => setView(v)} />
      </div>
      {view === 'table' ? (
        <HoldingsTable holdings={holdings} total={total} currency={currency} editable={editable} />
      ) : (
        <AllocationDonut
          ariaLabel="Holdings by account and position"
          groups={[
            { id: 'core', label: 'Core', color: 'var(--series-1)' },
            { id: 'opportunistic', label: 'Opportunistic', color: 'var(--series-2)' },
          ]}
          slices={(sizeBy === 'value' ? priced : holdings).map((h) => ({
            id: h.ticker,
            group: h.bucket,
            label: h.name,
            short: h.ticker,
            value: sizeBy === 'value' ? (h.value ?? 0) : totalTarget > 0 ? (h.target / totalTarget) * total : 0,
            warn: h.alerts.some((a) => a.kind === 'drop'),
            sub: (
              <span className="num">
                <Move v={h.gainPct}>{pctS(h.gainPct)}</Move> <span className="text-muted">P/L · day</span> <Move v={h.dayChangePct}>{pctS(h.dayChangePct)}</Move>
              </span>
            ),
          }))}
          centre={sizeBy === 'value' ? { label: 'Invested', value: m(total), sub: `${priced.length} positions` } : { label: 'Target mix', value: m(total), sub: 'sized by target weight' }}
          money={(v) => m(v)}
          legendExtra={(id) => {
            const h = byTicker.get(id);
            if (!h) return null;
            const over = (h.weight ?? 0) - h.target;
            return (
              <span title="Weight now / target" className={Math.abs(over) >= 0.01 ? 'text-caution' : undefined}>
                {pct0(h.weight)} <span className="opacity-60">/ {pct0(h.target)}</span>
              </span>
            );
          }}
          details={(id) => {
            const h = byTicker.get(id);
            return h ? <HoldingCard h={h} currency={currency} /> : null;
          }}
        />
      )}
    </div>
  );
}

function HoldingCard({ h, currency }: { h: HoldingView; currency: string }) {
  const m = (n: number | null | undefined, d = 0) => money(n, currency, d);
  const upside = h.analyst?.target && h.nativePrice ? h.analyst.target / h.nativePrice - 1 : null;
  const status = h.alerts.find((a) => a.kind !== 'stale');
  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link href={`/companies/${encodeURIComponent(h.ticker)}`} className="font-serif text-2xl text-ink hover:underline underline-offset-4">{h.name}</Link>
        <span className="text-sm text-muted">{h.ticker}</span>
        <span className="ml-auto">{status ? <Pill tone={status.kind === 'drop' ? 'bad' : 'caution'}>{status.kind === 'drop' ? 'well below cost' : 'above target'}</Pill> : <Pill tone="good">OK</Pill>}</span>
      </div>
      <p className="text-sm text-ink-2 mt-0.5">{h.what}</p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 mt-4 text-sm">
        <Stat k="Value">{m(h.value)}</Stat>
        <Stat k="P/L">
          <Move v={h.gain}>{m(h.gain)}</Move> <Move v={h.gainPct} className="text-xs">{pctS(h.gainPct)}</Move>
        </Stat>
        <Stat k="Today">
          <Move v={h.dayChangePct}>{pctS(h.dayChangePct)}</Move>
        </Stat>
        <Stat k="Shares">{h.qty.toLocaleString('en-US')}</Stat>
        <Stat k="Price">{m(h.price, 2)}</Stat>
        <Stat k="Avg cost">{m(h.avgCost, 2)}</Stat>
        <Stat k="Next results">{h.earnings ? `${day(h.earnings.date)}${h.earnings.confirmed ? '' : ' (est.)'}` : h.reports ? '-' : 'n/a (ETF)'}</Stat>
        <Stat k="Consensus">{h.analyst?.consensus ? `${h.analyst.consensus}${h.analyst.target ? `, ${money(h.analyst.target, 'USD')} (${pctS(upside, 0)})` : ''}` : '-'}</Stat>
      </div>

      <div className="mt-4 max-w-sm">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="text-ink num">Weight {pct0(h.weight)}</span>
          <span className="text-muted">{h.target > 0 ? `target ${pct0(h.target)}` : 'no target'}</span>
        </div>
        {h.target > 0 && <TargetBar value={h.weight ?? 0} target={h.target} max={h.target * 2} />}
      </div>

      <div className="grid sm:grid-cols-2 gap-5 mt-5 text-sm">
        <Block title="Thesis">{h.why || '-'}</Block>
        <Block title="Sell trigger">{h.trigger || 'None.'}</Block>
        <Block title="Key data">{h.watch}</Block>
        <Block title="Action">{h.plan}</Block>
      </div>
      {h.alerts.map((a) => (
        <p key={a.kind} className={`mt-3 text-sm ${a.kind === 'drop' ? 'text-bad' : 'text-caution'}`}>
          {a.text}
        </p>
      ))}
      <Link className="text-link text-sm inline-block mt-4" href={`/companies/${encodeURIComponent(h.ticker)}`}>
        Open company page →
      </Link>
    </div>
  );
}
