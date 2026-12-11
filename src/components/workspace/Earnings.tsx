'use client';

import { useState } from 'react';
import type { Adjustment } from '@/lib/calc/earnings';
import type { AnnualRow, Fig } from '@/lib/dataset';
import { lastN } from '@/lib/calc/analysis';
import { useWs } from './context';
import { Calc, Card, cx, NumInput, Reviewed, SectionTitle, Segmented, Src, Unavailable } from '../ui';
import { money, pct, perShare, shares as fmtShares } from '../format';

export function FigCell({ fig, fmt = (v: number) => money(v) }: { fig: Fig | null | undefined; fmt?: (v: number) => string }) {
  if (!fig) return <span className="text-muted" title="Not reported under a standard tag for this period">-</span>;
  return (
    <a href={fig.src.url} target="_blank" rel="noreferrer" className="num text-ink hover:underline decoration-link/50" title={`${fig.src.tag}\n${fig.src.form} filed ${fig.src.filed}${fig.derivation ? `\n${fig.derivation}` : ''}`}>
      {fmt(fig.value)}
      {fig.derivation ? <sup className="text-link">*</sup> : null}
    </a>
  );
}

export function CalcCell({ v, fmt }: { v: number | null; fmt: (v: number) => string }) {
  return v === null || !Number.isFinite(v) ? <span className="text-muted">-</span> : <span className="calc">{fmt(v)}</span>;
}

export function Table({ head, rows, firstColWidth = 'min-w-[14rem]' }: { head: React.ReactNode[]; rows: React.ReactNode[][]; firstColWidth?: string }) {
  return (
    <div className="overflow-x-auto -mx-1">
      <table className="w-full text-sm border-collapse">
        <thead>
          <tr className="border-b border-rule-strong">
            {head.map((h, i) => (
              <th key={i} className={cx('py-1.5 px-2 font-medium text-xs text-muted whitespace-nowrap', i === 0 ? `text-left ${firstColWidth}` : 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-rule/70 last:border-b-0">
              {r.map((c, j) => (
                <td key={j} className={cx('py-1.5 px-2 whitespace-nowrap', j === 0 ? 'text-left text-ink-2' : 'text-right')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const ratio = (a: Fig | null, b: Fig | null) => (a && b && b.value !== 0 ? a.value / b.value : null);

export function EarningsSection() {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const years = lastN(ds.annual, 6);
  const [draft, setDraft] = useState({ label: '', amount: '', rationale: '' });

  const setAdj = (id: string, patch: Partial<Adjustment>) => setA({ adjustments: a.adjustments.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  const effect = (id: string) => an.earnings.proposedEffects.find((e) => e.id === id)?.perShare ?? null;

  const rows: React.ReactNode[][] = [
    ['Revenue', ...years.map((y) => <FigCell key={y.label} fig={y.revenue} />)],
    ['Gross margin', ...years.map((y) => <CalcCell key={y.label} v={ratio(y.grossProfit, y.revenue)} fmt={(v) => pct(v)} />)],
    ['Operating margin', ...years.map((y) => <CalcCell key={y.label} v={ratio(y.operatingIncome, y.revenue)} fmt={(v) => pct(v)} />)],
    ['Net income', ...years.map((y) => <FigCell key={y.label} fig={y.netIncome} />)],
    ['Effective tax rate', ...years.map((y) => <CalcCell key={y.label} v={ratio(y.incomeTax, y.pretaxIncome)} fmt={(v) => pct(v)} />)],
    ['Diluted EPS (reported)', ...years.map((y) => <FigCell key={y.label} fig={y.epsDiluted} fmt={(v) => perShare(v)} />)],
    ['Diluted shares', ...years.map((y) => <FigCell key={y.label} fig={y.dilutedShares} fmt={fmtShares} />)],
  ];

  const w = an.earnings.working;
  const r = an.earnings.reportedEps;

  return (
    <section>
      <SectionTitle id="w-earnings" sub="Reported earnings first. Adjustments are shown separately and change working EPS only when a person accepts them.">
        Earnings
      </SectionTitle>

      <Card className="mb-4">
        <Table head={['USD', ...years.map((y: AnnualRow) => `${y.label}`)]} rows={rows} />
        <p className="text-[11px] text-muted mt-2">Fiscal years end {years.at(-1)?.end.slice(5)}. Click a reported figure to open its filing. * derived or adjusted - hover for how.</p>
      </Card>

      <div className="grid md:grid-cols-2 gap-4 mb-4">
        <Card title="Reported EPS">
          {r.ok ? (
            <>
              <p className="font-serif text-3xl num text-ink">{perShare(r.value.value)}</p>
              <p className="text-xs text-muted mt-1">
                {r.value.period} {r.value.fig && <Src fig={r.value.fig} />}
              </p>
              <p className="text-xs text-ink-2 mt-2">{r.value.note}</p>
            </>
          ) : (
            <Unavailable reason={r.reason} />
          )}
          <div className="mt-3">
            <Segmented
              ariaLabel="EPS period"
              value={a.epsPeriod}
              onChange={(v) => setA({ epsPeriod: v })}
              options={[
                { value: 'ttm', label: 'Trailing 12 months' },
                { value: 'fy', label: 'Last fiscal year' },
              ]}
            />
          </div>
        </Card>
        <Card title="Working EPS (our figure)">
          {w.ok ? (
            <>
              <p className="font-serif text-3xl calc">{perShare(w.value.workingEps)}</p>
              <p className="text-xs text-muted mt-1">
                Reported {perShare(w.value.reportedEps)} {w.value.adjustmentEffect >= 0 ? '+' : '−'} {perShare(Math.abs(w.value.adjustmentEffect))} from{' '}
                {w.value.appliedCount} accepted adjustment(s)
                {w.value.pendingCount ? `; ${w.value.pendingCount} proposal(s) not applied` : ''}
              </p>
            </>
          ) : (
            <Unavailable reason={w.reason} />
          )}
        </Card>
      </div>

      <Card title="Potentially unusual or volatile items" aside="from filings; recurrence over the last five years">
        {ds.unusual.length === 0 ? (
          <p className="text-sm text-muted">
            No standard-tagged impairment, restructuring, investment gain, disposal, litigation or discontinued-operations item above 2% of pre-tax income in the last five years. Companies can tag such items under their own
            extensions, which this check cannot see - read the income-statement notes.
          </p>
        ) : (
          <Table
            head={['Item', ...(ds.unusual[0].byYear.map((y) => y.label) ?? []), 'Recurs']}
            rows={ds.unusual.map((u) => [
              <span key="l" title={u.note}>
                {u.label}
              </span>,
              ...u.byYear.map((y) => <FigCell key={y.label} fig={y.fig} />),
              <span key="r" className={u.recurrence.present >= 3 ? 'text-caution' : 'text-ink-2'}>
                {u.recurrence.present}/{u.recurrence.of}
              </span>,
            ])}
          />
        )}
      </Card>

      <Card className="mt-4" title="Adjustments" aside={<Reviewed what="Earnings adjustments" checked={a.reviewed.earnings} onChange={(v) => setA({ reviewed: { ...a.reviewed, earnings: v } })} />}>
        <p className="text-xs text-muted mb-3">
          The code proposes an adjustment only for a non-recurring charge or for a gain (removing a gain can only lower earnings). Stock-based compensation, recurring restructuring and genuine reinvestment are never proposed as one-off.
        </p>
        {a.adjustments.length === 0 && <p className="text-sm text-muted mb-3">No adjustments proposed. Working EPS equals reported EPS.</p>}
        <ul className="space-y-3">
          {a.adjustments.map((x) => (
            <li key={x.id} className={cx('border rounded p-3', x.status === 'accepted' ? 'border-good/40' : x.status === 'rejected' ? 'border-rule opacity-70' : 'border-caution/40 bg-caution-bg/40')}>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="font-medium text-ink">{x.label}</span>
                <span className="text-xs text-muted">{x.origin === 'filings' ? 'proposed from filings' : 'added by analyst'}</span>
                {x.sourceUrl && (
                  <a href={x.sourceUrl} className="src text-xs" target="_blank" rel="noreferrer">
                    {x.sourceLabel} ↗
                  </a>
                )}
                <span className="ml-auto text-xs uppercase tracking-wider font-semibold">{x.status}</span>
              </div>
              <p className="text-xs text-ink-2 mt-1">{x.rationale}</p>
              <div className="flex flex-wrap items-center gap-4 mt-2 text-sm">
                <span>
                  Pre-tax <span className="num">{money(x.preTaxAmount)}</span>
                </span>
                <span className="flex items-center gap-1">
                  Tax <NumInput ariaLabel="Tax rate" pct value={x.taxRate} onChange={(v) => setAdj(x.id, { taxRate: v ?? 0 })} width="w-16" />
                </span>
                <span>
                  EPS effect <CalcCell v={effect(x.id)} fmt={(v) => `${v >= 0 ? '+' : '−'}${perShare(Math.abs(v))}`} />
                </span>
                <span className="ml-auto flex gap-1.5 no-print">
                  <button className="text-xs px-2 py-1 rounded border border-good/50 text-good" onClick={() => setAdj(x.id, { status: 'accepted' })}>
                    Accept
                  </button>
                  <button className="text-xs px-2 py-1 rounded border border-rule text-ink-2" onClick={() => setAdj(x.id, { status: 'rejected' })}>
                    Reject
                  </button>
                  {x.origin === 'analyst' && (
                    <button className="text-xs px-2 py-1 rounded border border-rule text-muted" onClick={() => setA({ adjustments: a.adjustments.filter((y) => y.id !== x.id) })}>
                      Remove
                    </button>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <form
          className="mt-4 grid sm:grid-cols-[1fr_9rem_auto] gap-2 items-start no-print"
          onSubmit={(e) => {
            e.preventDefault();
            const amt = Number(draft.amount) * 1e6;
            if (!draft.label.trim() || !Number.isFinite(amt) || !draft.rationale.trim()) return;
            setA({
              adjustments: [
                ...a.adjustments,
                {
                  id: `analyst-${Date.now()}`,
                  label: draft.label.trim(),
                  preTaxAmount: amt,
                  taxRate: a.taxRate,
                  rationale: draft.rationale.trim(),
                  status: 'proposed',
                  origin: 'analyst',
                  period: r.ok ? r.value.period : '',
                },
              ],
            });
            setDraft({ label: '', amount: '', rationale: '' });
          }}
        >
          <input className="field-input px-2 py-1.5 text-sm" placeholder="Add an adjustment: item" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} aria-label="Adjustment item" />
          <input className="field-input px-2 py-1.5 text-sm num" placeholder="Pre-tax, $m (+ adds back)" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} aria-label="Pre-tax amount in millions" />
          <button className="text-sm px-3 py-1.5 rounded border border-input-rule bg-input-bg">Add</button>
          <input className="field-input px-2 py-1.5 text-sm sm:col-span-3" placeholder="Rationale (required): why this is not part of sustainable earnings" value={draft.rationale} onChange={(e) => setDraft({ ...draft, rationale: e.target.value })} aria-label="Adjustment rationale" />
        </form>
      </Card>
      <p className="text-xs text-muted mt-3">
        P/E on reported EPS: <Calc m={an.multiples[0].value} render={(v) => `${v.toFixed(1)}×`} />. On working EPS: <Calc m={an.multiples[1].value} render={(v) => `${v.toFixed(1)}×`} />.
      </p>
    </section>
  );
}
