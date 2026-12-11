'use client';

import type { Analysis, CaseName } from '@/lib/calc/analysis';
import type { SensitivityGrid } from '@/lib/calc/dcf';
import { revenueCagr } from '@/lib/calc/analysis';
import { dcfRange } from '@/lib/calc/summary';
import { useWs } from './context';
import { Calc, Card, cx, NumInput, Reviewed, SectionTitle, Segmented, Unavailable } from '../ui';
import { money, mult, pct, perShare } from '../format';

export function limitations(an: Analysis, years: number): string[] {
  const out = [
    'A DCF is one lens. Its output moves more with the discount rate and terminal assumptions than with anything in the filings.',
    'Growth fades linearly to the terminal rate; real businesses do not follow straight lines.',
  ];
  if (an.dcf.ok && an.dcf.value.terminalShare > 0.6)
    out.push(`${pct(an.dcf.value.terminalShare, 0)} of modelled value lies beyond year ${years} (terminal value).`);
  out.push('Net debt is read from one balance sheet; debt maturities, pensions, minority interests and contingent liabilities are not modelled - check the notes.');
  return out;
}

function SensitivityTable({ g, price }: { g: SensitivityGrid; price: number | null }) {
  return (
    <div className="overflow-x-auto">
      <table className="text-sm num mx-auto">
        <thead>
          <tr>
            <th className="text-[11px] text-muted font-normal px-2 py-1 text-left">WACC ↓ / terminal →</th>
            {g.terminalAxis.map((t) => (
              <th key={t} className="text-[11px] text-muted font-normal px-3 py-1 text-right">
                {pct(t)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {g.perShare.map((row, i) => (
            <tr key={g.waccAxis[i]}>
              <th className="text-[11px] text-muted font-normal px-2 py-1 text-left">{pct(g.waccAxis[i])}</th>
              {row.map((v, j) => {
                const centre = i === 2 && j === 2;
                const vsPrice = v !== null && price ? v / price - 1 : null;
                return (
                  <td key={j} className={cx('px-3 py-1 text-right', centre && 'font-semibold outline outline-1 outline-rule-strong', vsPrice === null ? 'text-muted' : vsPrice >= 0 ? 'text-good' : 'text-bad')}>
                    {v === null ? '-' : perShare(v, 0)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-muted text-center mt-1">Modelled value per share. Green: above the current price; red: below. Colour shows direction only.</p>
    </div>
  );
}

export function ValuationSection({ part }: { part: 'scenarios' | 'dcf' }) {
  const { ds, an, edit, setA } = useWs();
  const a = edit.assumptions;
  const px = an.price.ok ? an.price.value.value : null;
  const range = dcfRange(an.sensitivity);
  const hist = revenueCagr(ds);
  const setCase = (c: CaseName, patch: Partial<(typeof a.scenarios)[CaseName]>) => setA({ scenarios: { ...a.scenarios, [c]: { ...a.scenarios[c], ...patch } } });

  if (!ds.route.supported) {
    return (
      <section>
        <SectionTitle id="w-valuation">Valuation</SectionTitle>
        <Card>
          <p className="text-sm text-ink">{ds.route.reason}</p>
          {ds.route.futureMethod && <p className="text-sm text-muted mt-2">A future release would assess: {ds.route.futureMethod}</p>}
        </Card>
      </section>
    );
  }

  return (
    <section>
      {part === 'scenarios' ? (
        <SectionTitle id="w-valuation" sub="What we might earn over the holding period, from a starting figure, a growth rate and an exit multiple. Not a verdict.">
          Return scenarios
        </SectionTitle>
      ) : (
        <SectionTitle id="w-dcf" sub="A discounted-cash-flow model and what the current price implies. One lens among several; the range matters more than any single number.">
          Discounted cash flow
        </SectionTitle>
      )}

      {part === 'scenarios' && (<>
      <Card title="Prices" className="mb-4">
        <div className="flex flex-wrap gap-x-10 gap-y-3 items-end">
          <div>
            <p className="text-xs text-muted">Current price</p>
            {an.price.ok ? (
              <p className="font-serif text-2xl num">
                {perShare(an.price.value.value)}{' '}
                <span className="text-xs text-muted font-sans">
                  {an.price.value.manual ? 'entered manually' : ds.price.provider}
                </span>
              </p>
            ) : (
              <Unavailable reason={an.price.reason} />
            )}
          </div>
          <label className="text-sm">
            <span className="block text-xs text-muted mb-1">Proposed entry price (our input)</span>
            <NumInput ariaLabel="Entry price" value={a.entryPrice} onChange={(x) => setA({ entryPrice: x })} step={1} suffix="USD" />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-muted mb-1">Required return - our hurdle for equity</span>
            <NumInput ariaLabel="Required return" pct value={a.requiredReturn} onChange={(x) => setA({ requiredReturn: x ?? 0.1 })} />
          </label>
          {!ds.price.price && (
            <label className="text-sm">
              <span className="block text-xs text-muted mb-1">Manual price (provider unavailable)</span>
              <NumInput
                ariaLabel="Manual price"
                value={a.manualPrice?.value ?? null}
                onChange={(x) => setA({ manualPrice: x === null ? null : { value: x, note: a.manualPrice?.note ?? 'entered manually', enteredAt: new Date().toISOString() } })}
                suffix="USD"
              />
            </label>
          )}
        </div>
      </Card>

      {/* ------------------------------------------------ Scenarios */}
      <Card title={`${a.horizonYears}-year shareholder-return scenarios`} aside={<Reviewed what="Scenarios" checked={a.reviewed.scenarios} onChange={(x) => setA({ reviewed: { ...a.reviewed, scenarios: x } })} />}>
        <div className="flex flex-wrap gap-4 items-center mb-3 text-sm">
          <span className="flex items-center gap-2">
            Start from
            <Segmented
              ariaLabel="Scenario metric"
              value={a.scenarioMetric}
              onChange={(x) => setA({ scenarioMetric: x })}
              options={
                ds.route.financial
                  ? [
                      { value: 'bvps', label: a.fin?.tangible ?? ds.route.financial === 'bank' ? 'Tangible book per share' : 'Book value per share' },
                      { value: 'eps', label: 'Working EPS' },
                    ]
                  : [
                      { value: 'eps', label: 'Working EPS' },
                      { value: 'fcfPerShare', label: 'FCF per share' },
                    ]
              }
            />
          </span>
          <span>
            = <Calc m={an.scenarios.startMetric} render={(v) => perShare(v)} />
          </span>
          <span className="flex items-center gap-2">
            Holding period <NumInput ariaLabel="Holding period" value={a.horizonYears} onChange={(x) => setA({ horizonYears: Math.max(1, Math.min(15, Math.round(x ?? 5))) })} suffix="years" width="w-16" />
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-rule-strong text-xs text-muted">
                <th className="text-left py-1.5 font-medium">Case</th>
                <th className="text-right py-1.5 font-medium">Growth / yr</th>
                <th className="text-right py-1.5 font-medium">Exit multiple</th>
                <th className="text-right py-1.5 font-medium">Payout</th>
                <th className="text-right py-1.5 font-medium">Exit price</th>
                <th className="text-right py-1.5 font-medium">Dividends</th>
                <th className="text-right py-1.5 font-medium">Return at current</th>
                <th className="text-right py-1.5 font-medium">Return at entry</th>
              </tr>
            </thead>
            <tbody>
              {(['bear', 'base', 'bull'] as CaseName[]).map((c) => {
                const r = an.scenarios.cases[c];
                const s = a.scenarios[c];
                return (
                  <tr key={c} className="border-b border-rule/70 align-top">
                    <td className="py-2 capitalize font-medium">
                      {c}
                      <input
                        className="field-input block w-full mt-1 px-2 py-1 text-xs font-normal normal-case"
                        placeholder="What has to happen"
                        value={s.narrative}
                        onChange={(e) => setCase(c, { narrative: e.target.value })}
                        aria-label={`${c} case narrative`}
                      />
                    </td>
                    <td className="py-2 text-right"><NumInput ariaLabel={`${c} growth`} pct value={s.growth} onChange={(x) => setCase(c, { growth: x ?? 0 })} width="w-20" /></td>
                    <td className="py-2 text-right"><NumInput ariaLabel={`${c} exit multiple`} value={s.exitMultiple} onChange={(x) => setCase(c, { exitMultiple: x ?? 0 })} suffix="×" width="w-16" step={a.scenarioMetric === 'bvps' ? 0.1 : 1} /></td>
                    <td className="py-2 text-right"><NumInput ariaLabel={`${c} payout`} pct value={s.payoutRatio} onChange={(x) => setCase(c, { payoutRatio: Math.min(1, Math.max(0, x ?? 0)) })} width="w-16" step={5} /></td>
                    <td className="py-2 text-right"><Calc m={r.exitPrice} render={(v) => perShare(v, 0)} /></td>
                    <td className="py-2 text-right"><Calc m={r.dividends} render={(v) => perShare(v, 0)} /></td>
                    <td className="py-2 text-right"><Calc m={r.returnAtPrice} render={(v) => pct(v, 1, true)} /></td>
                    <td className="py-2 text-right font-medium"><Calc m={r.returnAtEntry} render={(v) => pct(v, 1, true)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted mt-3">
          Annualised returns include dividends at each year end. Exit multiples are applied to the final-year {an.scenarios.metricLabel};{' '}
          {a.scenarioMetric === 'bvps' && an.financial ? (
            <>
              growth is how fast book value grows (return on equity × the share of earnings kept), and dividends are the payout share of earnings. For context, today’s price to book is{' '}
              <Calc m={an.financial.priceToBook} render={(v) => mult(v)} />, price to tangible book <Calc m={an.financial.priceToTangibleBook} render={(v) => mult(v)} />.{' '}
            </>
          ) : (
            <>
              for context the current P/E is <Calc m={an.multiples[1].value} render={(v) => mult(v)} /> and revenue grew {hist === null ? '-' : pct(hist)} a year over the last three years.{' '}
            </>
          )}
          <strong className="text-ink-2">The bear case is a plausible bad outcome, not the worst case: losses can exceed it</strong> through permanent impairment, dilution, fraud or a multiple far below history.
        </p>
      </Card>

      </>)}

      {part === 'dcf' && (<>
      {/* ------------------------------------------------ DCF */}
      <Card title="Model" aside={<Reviewed what="DCF assumptions" checked={a.reviewed.dcf} onChange={(x) => setA({ reviewed: { ...a.reviewed, dcf: x } })} />}>
        <div className="grid lg:grid-cols-[22rem_1fr] gap-6">
          <div className="space-y-3 text-sm">
            <div>
              <p className="text-xs text-muted mb-1">Discount rate</p>
              <Segmented ariaLabel="WACC mode" value={a.waccMode} onChange={(x) => setA({ waccMode: x })} options={[{ value: 'direct', label: 'Enter WACC' }, { value: 'build', label: 'Build from components' }]} />
            </div>
            {a.waccMode === 'direct' ? (
              <label className="flex items-center justify-between">
                WACC <NumInput ariaLabel="WACC" pct value={a.wacc} onChange={(x) => setA({ wacc: x ?? 0.09 })} step={0.25} />
              </label>
            ) : (
              <div className="space-y-2">
                <label className="flex items-center justify-between">Cost of equity <NumInput ariaLabel="Cost of equity" pct value={a.costOfEquity} onChange={(x) => setA({ costOfEquity: x ?? 0.095 })} step={0.25} /></label>
                <label className="flex items-center justify-between">Pre-tax cost of debt <NumInput ariaLabel="Cost of debt" pct value={a.preTaxCostOfDebt} onChange={(x) => setA({ preTaxCostOfDebt: x ?? 0.05 })} step={0.25} /></label>
                <label className="flex items-center justify-between">Tax rate <NumInput ariaLabel="Tax rate" pct value={a.taxRate} onChange={(x) => setA({ taxRate: x ?? 0.21 })} /></label>
                <p className="text-xs">
                  {an.wacc.ok && an.wacc.value.detail?.ok ? (
                    <span className="calc">
                      WACC {pct(an.wacc.value.wacc, 2)} = {pct(an.wacc.value.detail.equityWeight, 0)} equity × {pct(a.costOfEquity)} + {pct(an.wacc.value.detail.debtWeight, 0)} debt × {pct(an.wacc.value.detail.afterTaxCostOfDebt, 2)} after tax
                    </span>
                  ) : !an.wacc.ok ? (
                    <Unavailable inline reason={an.wacc.reason} />
                  ) : null}
                </p>
              </div>
            )}
            <p className="text-xs text-muted leading-relaxed">
              WACC is the blended return required by all capital providers - shareholders and lenders - weighted by market value. It is the right rate for cash flow available to both, which is why the starting
              cash flow is unlevered. It is not the cost of equity, and not our own required return; that hurdle is set separately above and applied to the scenario returns.
            </p>
            <label className="flex items-center justify-between">Initial growth <NumInput ariaLabel="Initial growth" pct value={a.initialGrowth} onChange={(x) => setA({ initialGrowth: x ?? 0 })} /></label>
            <label className="flex items-center justify-between">Terminal growth <NumInput ariaLabel="Terminal growth" pct value={a.terminalGrowth} onChange={(x) => setA({ terminalGrowth: x ?? 0.025 })} step={0.25} /></label>
            <label className="flex items-center justify-between">Forecast period <NumInput ariaLabel="Forecast years" value={a.years} onChange={(x) => setA({ years: Math.max(1, Math.min(30, Math.round(x ?? 10))) })} suffix="years" width="w-16" /></label>
            <p className="text-xs text-muted">Growth fades linearly from the initial rate to the terminal rate by the final year. Starting cash flow: {an.cashFlow.period} basis (W2).</p>
          </div>

          <div>
            {!an.dcf.ok ? (
              <Unavailable reason={an.dcf.reason} />
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-4 mb-4">
                  <div className="border border-rule rounded p-3">
                    <p className="text-xs text-muted">Modelled value per share (±1pt WACC, ±0.5pt terminal)</p>
                    <p className="font-serif text-2xl calc">{range ? `${perShare(range.lo, 0)} – ${perShare(range.hi, 0)}` : '-'}</p>
                    <p className="text-xs text-muted">
                      Centre case <span className="calc">{perShare(an.dcf.value.perShare, 0)}</span>
                      {px ? <> vs price {perShare(px, 0)}</> : null}
                    </p>
                  </div>
                  <div className="border border-rule rounded p-3">
                    <p className="text-xs text-muted">What the current price implies</p>
                    <p className="font-serif text-2xl calc">
                      <Calc m={an.reverse.atPrice} render={(v) => pct(v)} />
                    </p>
                    <p className="text-xs text-muted">
                      initial growth in unlevered cash flow, fading to {pct(a.terminalGrowth)} over {a.years} years at {an.wacc.ok ? pct(an.wacc.value.wacc, 2) : '-'}. At the entry price:{' '}
                      <Calc m={an.reverse.atEntry} render={(v) => pct(v)} />.
                    </p>
                  </div>
                </div>
                <table className="w-full text-sm mb-4">
                  <tbody>
                    <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">PV of forecast cash flows</td><td className="text-right calc">{money(an.dcf.value.pvExplicit)}</td></tr>
                    <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">PV of terminal value ({pct(an.dcf.value.terminalShare, 0)} of total)</td><td className="text-right calc">{money(an.dcf.value.pvTerminal)}</td></tr>
                    <tr className="border-b border-rule/70"><td className="py-1 font-medium">Modelled enterprise value</td><td className="text-right calc font-medium">{money(an.dcf.value.modelledEnterpriseValue)}</td></tr>
                    <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">Less net debt (W4; negative = net cash)</td><td className="text-right calc">{an.netDebt.value.ok ? money(-an.netDebt.value.value) : '-'}</td></tr>
                    <tr className="border-b border-rule/70"><td className="py-1 font-medium">Modelled equity value</td><td className="text-right calc font-medium">{money(an.dcf.value.modelledEquityValue)}</td></tr>
                    <tr className="border-b border-rule/70"><td className="py-1 text-ink-2">÷ diluted shares</td><td className="text-right calc">{an.shares.ok ? `${(an.shares.value.value / 1e9).toFixed(3)}bn` : '-'}</td></tr>
                    <tr><td className="py-1 text-muted">For comparison: market enterprise value (price × shares + net debt)</td><td className="text-right calc text-muted"><Calc m={an.market.marketEv} render={(v) => money(v)} /></td></tr>
                  </tbody>
                </table>
                {an.sensitivity && <SensitivityTable g={an.sensitivity} price={px} />}
                <details className="mt-4 text-sm">
                  <summary className="cursor-pointer text-ink-2">Year-by-year projection</summary>
                  <table className="w-full mt-2 num">
                    <thead><tr className="text-xs text-muted"><th className="text-left">Year</th><th className="text-right">Growth</th><th className="text-right">Cash flow</th><th className="text-right">Discount factor</th><th className="text-right">Present value</th></tr></thead>
                    <tbody>
                      {an.dcf.value.rows.map((r) => (
                        <tr key={r.year} className="border-b border-rule/50"><td>{r.year}</td><td className="text-right calc">{pct(r.growth)}</td><td className="text-right calc">{money(r.cashFlow)}</td><td className="text-right calc">{r.discountFactor.toFixed(3)}</td><td className="text-right calc">{money(r.presentValue)}</td></tr>
                      ))}
                      <tr><td>Terminal</td><td className="text-right calc">{pct(a.terminalGrowth)}</td><td className="text-right calc">{money(an.dcf.value.terminalCashFlow)}</td><td className="text-right text-muted">÷ (WACC − g)</td><td className="text-right calc">{money(an.dcf.value.pvTerminal)}</td></tr>
                    </tbody>
                  </table>
                </details>
              </>
            )}
          </div>
        </div>
        <div className="mt-4 border-t border-rule pt-3">
          <p className="text-xs font-medium text-ink-2 mb-1">Limitations</p>
          <ul className="text-xs text-muted list-disc pl-4 space-y-0.5">{limitations(an, a.years).map((l) => <li key={l}>{l}</li>)}</ul>
        </div>
      </Card>

      <Card className="mt-4" title="Multiples at the current price">
        <div className="grid sm:grid-cols-3 gap-3">
          {an.multiples.map((m) => (
            <div key={m.label}>
              <p className="text-xs text-muted">{m.label}</p>
              <p className="text-lg">
                <Calc m={m.value} render={(v) => (m.label.includes('yield') ? pct(v) : mult(v))} />
              </p>
              <p className="text-[11px] text-muted">{m.note}</p>
            </div>
          ))}
        </div>
      </Card>
      </>)}
    </section>
  );
}
