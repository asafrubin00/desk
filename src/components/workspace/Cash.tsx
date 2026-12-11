'use client';

import { lastN, type Line } from '@/lib/calc/analysis';
import type { AnnualRow, TtmFigure } from '@/lib/dataset';
import { useWs } from './context';
import { CalcCell, FigCell, Table } from './Earnings';
import { Card, cx, Flags, NumInput, Reviewed, SectionTitle, Segmented, Src, Toggle, Unavailable } from '../ui';
import { money, pct } from '../format';

const v = (f: { value: number } | null | undefined) => (f ? f.value : null);
const div = (a: number | null, b: number | null) => (a !== null && b !== null && b !== 0 ? a / b : null);

export function LineTable({ lines, totalLabel, total }: { lines: Line[]; totalLabel: string; total: { ok: boolean; value?: number; reason?: string } }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className="border-b border-rule/70 align-top">
            <td className="py-1.5 pr-3 text-ink-2">
              {l.label}
              {l.note && <span className="block text-[11px] text-muted">{l.note}</span>}
            </td>
            <td className="py-1.5 pl-2 text-right whitespace-nowrap">
              {l.value === null ? (
                <span className="text-muted">not reported</span>
              ) : l.kind === 'reported' ? (
                <span className="num text-ink">{money(l.value)}</span>
              ) : l.kind === 'assumption' ? (
                <span className="num field-input px-1.5">{money(l.value)}</span>
              ) : (
                <span className="calc">{money(l.value)}</span>
              )}
              <span className="block">{l.fig && <Src fig={l.fig} />}</span>
            </td>
          </tr>
        ))}
        <tr className="border-t-2 border-rule-strong">
          <td className="py-2 font-medium text-ink">{totalLabel}</td>
          <td className="py-2 text-right font-medium">{total.ok ? <span className="calc">{money(total.value!)}</span> : <Unavailable inline reason={total.reason ?? ''} />}</td>
        </tr>
      </tbody>
    </table>
  );
}

function TtmNote({ t, label }: { t: TtmFigure; label: string }) {
  return (
    <li>
      <span className="text-ink-2">{label}:</span>{' '}
      <span className={cx(t.method === 'fallback-fiscal-year' && 'text-caution', t.method === 'unavailable' && 'text-muted')}>{t.explanation}</span>
    </li>
  );
}

export function CashSection() {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const years = lastN(ds.annual, 6);
  const fcf = (y: AnnualRow) => (y.ocf && y.capex ? y.ocf.value - y.capex.value : null);
  const residual = (y: AnnualRow) =>
    y.ocf && y.netIncome ? y.ocf.value - y.netIncome.value - (v(y.dAndA) ?? 0) - (v(y.sbc) ?? 0) - (v(y.deferredTax) ?? 0) : null;
  const t = ds.ttm;
  const ttmFcf = t.ocf.value !== null && t.capex.value !== null && t.ocf.through === t.capex.through ? t.ocf.value - t.capex.value : null;
  const ttmHead = t.ocf.method === 'annual-plus-ytd' ? `TTM ${t.ocf.through?.slice(0, 7)}` : t.ocf.method === 'unavailable' ? 'TTM' : 'TTM = FY';

  const rows: React.ReactNode[][] = [
    ['Operating cash flow', ...years.map((y) => <FigCell key={y.label} fig={y.ocf} />), <CalcCell key="t" v={t.ocf.value} fmt={money} />],
    ['Cash capital expenditure', ...years.map((y) => <FigCell key={y.label} fig={y.capex} />), <CalcCell key="t" v={t.capex.value} fmt={money} />],
    [<b key="b" className="font-medium text-ink">Free cash flow (OCF − capex)</b>, ...years.map((y) => <CalcCell key={y.label} v={fcf(y)} fmt={money} />), <CalcCell key="t" v={ttmFcf} fmt={money} />],
    ['FCF margin', ...years.map((y) => <CalcCell key={y.label} v={div(fcf(y), v(y.revenue))} fmt={(x) => pct(x)} />), <CalcCell key="t" v={div(ttmFcf, t.revenue.value)} fmt={(x) => pct(x)} />],
    ['FCF ÷ net income', ...years.map((y) => <CalcCell key={y.label} v={div(fcf(y), v(y.netIncome))} fmt={(x) => pct(x, 0)} />), <CalcCell key="t" v={div(ttmFcf, t.netIncome.value)} fmt={(x) => pct(x, 0)} />],
    ['Capex ÷ OCF', ...years.map((y) => <CalcCell key={y.label} v={div(v(y.capex), v(y.ocf))} fmt={(x) => pct(x, 0)} />), <CalcCell key="t" v={div(t.capex.value, t.ocf.value)} fmt={(x) => pct(x, 0)} />],
    ['Depreciation & amortisation', ...years.map((y) => <FigCell key={y.label} fig={y.dAndA} />), <CalcCell key="t" v={t.dAndA.value} fmt={money} />],
    ['Stock-based compensation', ...years.map((y) => <FigCell key={y.label} fig={y.sbc} />), <CalcCell key="t" v={t.sbc.value} fmt={money} />],
    ['SBC ÷ OCF', ...years.map((y) => <CalcCell key={y.label} v={div(v(y.sbc), v(y.ocf))} fmt={(x) => pct(x, 0)} />), ''],
    ['Working capital & other (residual)', ...years.map((y) => <CalcCell key={y.label} v={residual(y)} fmt={money} />), ''],
    ['Assets obtained under finance leases', ...years.map((y) => <FigCell key={y.label} fig={y.financeLeaseAssetsObtained} />), <CalcCell key="t" v={t.financeLeaseAssetsObtained.value} fmt={money} />],
    ['Finance lease principal repaid', ...years.map((y) => <FigCell key={y.label} fig={y.financeLeasePrincipal} />), <CalcCell key="t" v={t.financeLeasePrincipal.value} fmt={money} />],
    ['Acquisitions (net of cash)', ...years.map((y) => <FigCell key={y.label} fig={y.acquisitions} />), ''],
    ['Dividends paid', ...years.map((y) => <FigCell key={y.label} fig={y.dividendsPaid} />), ''],
    ['Share buybacks', ...years.map((y) => <FigCell key={y.label} fig={y.buybacks} />), ''],
    ['Net borrowing (issued − repaid)', ...years.map((y) => <CalcCell key={y.label} v={y.debtIssued || y.debtRepaid ? (v(y.debtIssued) ?? 0) - (v(y.debtRepaid) ?? 0) : null} fmt={money} />), ''],
  ];

  const q = ds.quarters;
  const cf = an.cashFlow;
  const flags = ds.flags.filter((f) => ['capex-step-up', 'finance-leases', 'sbc', 'acquisitions', 'returns-exceed-fcf', 'net-borrowing', 'negative-fcf'].includes(f.code) || f.code.startsWith('ttm-fallback'));

  return (
    <section>
      <SectionTitle id="w-cash" sub="Free cash flow here is operating cash flow minus cash capital expenditure, as reported. The basis used for valuation is built explicitly below.">
        Cash generation
      </SectionTitle>
      <Flags flags={flags} />
      <Card className="mt-4">
        <Table head={['USD', ...years.map((y) => y.label), ttmHead]} rows={rows.slice(0, 6)} />
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-ink-2">Show more: D&A, stock-based pay, working capital, leases, acquisitions, dividends, buybacks, borrowing</summary>
          <div className="mt-2">
            <Table head={['USD', ...years.map((y) => y.label), ttmHead]} rows={rows.slice(6)} />
          </div>
        </details>
        <p className="text-[11px] text-muted mt-2">
          Residual = OCF − net income − D&A − SBC − deferred tax: mostly working-capital movements. Items a company reports only under its own tags show as “-”.
        </p>
        <ul className="text-[11px] text-muted mt-2 space-y-0.5">
          <TtmNote t={t.ocf} label="TTM operating cash flow" />
          <TtmNote t={t.capex} label="TTM capex" />
        </ul>
      </Card>

      {q.length > 0 && (
        <details className="mt-4 bg-card border border-rule rounded-md p-4 sm:p-5">
          <summary className="cursor-pointer text-[13px] font-semibold uppercase tracking-wide text-ink-2">Recent quarters</summary>
          <p className="text-xs text-muted mt-2 mb-2">Quarters derived from year-to-date statements are marked *.</p>
          <Table
            head={['USD', ...q.map((x) => x.label)]}
            rows={[
              ['Revenue', ...q.map((x) => <FigCell key={x.end} fig={x.revenue} />)],
              ['Operating cash flow', ...q.map((x) => <FigCell key={x.end} fig={x.ocf} />)],
              ['Capex', ...q.map((x) => <FigCell key={x.end} fig={x.capex} />)],
              ['FCF', ...q.map((x) => <CalcCell key={x.end} v={x.ocf && x.capex ? x.ocf.value - x.capex.value : null} fmt={money} />)],
            ]}
          />
        </details>
      )}

      <Card className="mt-4" title="Cash-flow basis for valuation" aside={<Reviewed what="Cash-flow basis" checked={a.reviewed.cashFlow} onChange={(x) => setA({ reviewed: { ...a.reviewed, cashFlow: x } })} />}>
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted mb-1">Period</p>
              <Segmented
                ariaLabel="Cash-flow period"
                value={a.cashFlowPeriod}
                onChange={(x) => setA({ cashFlowPeriod: x })}
                options={[
                  { value: 'ttm', label: 'Trailing 12m' },
                  { value: 'fy', label: 'Last FY' },
                  { value: 'avg3', label: '3-yr average' },
                  { value: 'custom', label: 'Custom' },
                ]}
              />
            </div>
            {a.cashFlowPeriod === 'custom' ? (
              <div className="space-y-2">
                <label className="text-sm flex items-center gap-2">
                  Starting unlevered FCF ($bn)
                  <NumInput ariaLabel="Custom starting cash flow in billions" value={a.customBaseCashFlow === null ? null : a.customBaseCashFlow / 1e9} onChange={(x) => setA({ customBaseCashFlow: x === null ? null : x * 1e9 })} step={0.5} />
                </label>
                <textarea className="field-input w-full px-2 py-1.5 text-sm" rows={2} placeholder="Why this figure (required to be meaningful)" value={a.customBaseNote} onChange={(e) => setA({ customBaseNote: e.target.value })} aria-label="Custom basis rationale" />
              </div>
            ) : (
              <>
                <div>
                  <p className="text-xs text-muted mb-1">Capital spending</p>
                  <Segmented
                    ariaLabel="Capex basis"
                    value={a.capexBasis}
                    onChange={(x) => setA({ capexBasis: x })}
                    options={[
                      { value: 'reported', label: 'Reported cash capex' },
                      { value: 'da-proxy', label: 'D&A as maintenance proxy' },
                    ]}
                  />
                </div>
                <Toggle checked={a.deductFinanceLeaseAssets} onChange={(x) => setA({ deductFinanceLeaseAssets: x })} label="Deduct assets obtained under new finance leases" hint="Investment financed by leases does not pass through capex." />
                <Toggle checked={a.deductSbc} onChange={(x) => setA({ deductSbc: x })} label="Deduct stock-based compensation" hint="Treat share-based pay as a real cost to owners." />
                <Toggle checked={a.unleverInterest} onChange={(x) => setA({ unleverInterest: x })} label="Unlever: add back after-tax net interest" hint="Needed for consistency with WACC and a net-debt bridge." />
              </>
            )}
          </div>
          <div>
            <LineTable lines={cf.lines} totalLabel="Starting cash flow for the DCF (unlevered)" total={cf.base.ok ? { ok: true, value: cf.base.value } : { ok: false, reason: cf.base.reason }} />
            <div className="grid sm:grid-cols-2 gap-3 mt-3 text-xs">
              <div>
                <p className="font-medium text-ink-2 mb-1">Includes</p>
                <ul className="list-disc pl-4 space-y-0.5 text-ink-2">{cf.includes.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
              <div>
                <p className="font-medium text-ink-2 mb-1">Excludes</p>
                <ul className="list-disc pl-4 space-y-0.5 text-ink-2">{cf.excludes.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </section>
  );
}
