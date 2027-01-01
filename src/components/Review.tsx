import Link from 'next/link';
// The one- or two-page investment review: readable without the modelling screens,
// and printable. Rendered on the server from either the working draft or a frozen
// saved version.

import { analyse, type CaseName } from '@/lib/calc/analysis';
import { bookOf, fitAnalysis, gaps, QUESTIONS, statusOf, type Answer, type Draft, type FitContext, type PortfolioSettings } from '@/lib/assessment';
import { dcfRange } from '@/lib/calc/summary';
import { RichText } from './RichText';
import { date, money, pct, perShare } from './format';

interface VersionInfo {
  version_no: number;
  saved_at: string;
  saved_by: string;
  note: string | null;
  signoffs: { member: string; stance: string; comment: string | null; recorded_at: string }[];
}

function Text({ a, required = true }: { a: Answer | undefined; required?: boolean }) {
  if (!a || !a.text.trim()) return required ? <p className="text-caution italic">Not answered.</p> : <p className="text-muted italic">-</p>;
  // Citations are compacted to one line of references; the verified quotes stay in
  // the assessment, one click away, so the review stays within two pages.
  const byLabel = new Map<string, number[]>();
  (a.evidence ?? []).forEach((e, i) => byLabel.set(e.sourceLabel, [...(byLabel.get(e.sourceLabel) ?? []), i + 1]));
  const refs = [...byLabel.entries()];
  return (
    <div>
      {a.origin === 'ai' && <p className="text-[10px] uppercase tracking-wider text-ai font-semibold">AI draft - not yet reviewed by us</p>}
      <RichText text={a.text} rich={a.rich} className={`leading-snug ${a.origin === 'ai' ? 'text-ai' : 'text-ink'}`} />
      {(refs.length > 0 || a.origin === 'ai-accepted') && (
        <p className="mt-0.5 text-[10px] text-muted">
          {a.origin === 'ai-accepted' && 'Drafted by AI from the filing; reviewed and accepted. '}
          {refs.length > 0 && `Quotes verified in: ${refs.map(([label, ns]) => `[${ns.join(',')}] ${label}`).join('; ')}.`}
        </p>
      )}
    </div>
  );
}

function Block({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4">
      <h2 className="font-serif text-lg text-ink border-b border-rule-strong pb-0.5 mb-2">
        <span className="text-accent">{n}.</span> {title}
      </h2>
      {children}
    </section>
  );
}

function Pair({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-2">
      <p className="text-[10.5px] uppercase tracking-wide text-muted">{label}</p>
      {children}
    </div>
  );
}

export function Review({ draft, portfolio, live = null, version, recordedLabel }: { draft: Draft; portfolio: PortfolioSettings; live?: FitContext | null; version: VersionInfo | null; recordedLabel?: string | null }) {
  const ds = draft.dataset;
  const a = draft.assumptions;
  const an = analyse(ds, a);
  const ans = draft.answers;
  const range = dcfRange(an.sensitivity);
  const bear = an.scenarios.cases.bear;
  const entry = a.entryPrice ?? (an.price.ok ? an.price.value.value : null);
  const bearLoss = bear.exitPrice.ok && bear.dividends.ok && entry ? (bear.exitPrice.value + bear.dividends.value) / entry - 1 : null;
  const pf: PortfolioSettings = { ...portfolio, limits: portfolio.limits ?? { maxPositionPct: null, maxSectorPct: null, notes: '' } };
  const fit = fitAnalysis(pf, draft.fit, ds.identity.ticker, ds.identity.sicDescription ?? '', bearLoss, live);
  const isLive = bookOf(draft.fit) === 'live';
  const lv = fit.live;
  const lm = (n: number) => money(n, { ccy: lv?.currency ?? 'GBP' });
  const status = statusOf(draft, an, null, fit);
  const open = gaps(draft, an, fit).filter((g) => g.severity === 'material');
  const d = draft.decision;
  const latestStance = new Map((version?.signoffs ?? []).map((s) => [s.member, s]));
  const q = (id: string) => QUESTIONS.find((x) => x.id === id)!;
  const f = (qid: string, fid: string) => q(qid).fields.find((x) => x.id === fid)!;
  const ccy = portfolio.baseCurrency;

  return (
    <article className="max-w-[820px] mx-auto bg-card print:bg-white px-8 py-8 print:p-0 text-[13px] print:text-[10pt] leading-snug border border-rule print:border-0 my-6 print:my-0">
      <header className="border-b-2 border-ink pb-3">
        <div className="flex justify-between items-baseline gap-4">
          <p className="text-[11px] uppercase tracking-[0.18em] text-muted">Desk · Investment review · private</p>
          <p className="text-[11px] text-muted">
            {version ? `Version ${version.version_no} · saved ${date(version.saved_at)} by ${version.saved_by}` : `Working draft · printed ${date(new Date().toISOString())}`}
          </p>
        </div>
        <h1 className="font-serif text-3xl text-ink mt-1">
          <Link href={`/companies/${encodeURIComponent(ds.identity.ticker)}`} className="hover:underline underline-offset-4">{ds.identity.name}</Link> <span className="text-muted text-xl font-sans">{ds.identity.ticker}</span>
        </h1>
        <p className="text-[11px] text-muted mt-1">
          Price {an.price.ok ? `${perShare(an.price.value.value)} ${ds.price.currency ?? ''}` : 'unavailable'}
          {an.price.ok && !an.price.value.manual ? ` at ${date(ds.price.asOf, true)} (${ds.price.provider})` : an.price.ok ? ' (entered manually)' : ''} · Latest filing{' '}
          {ds.latestFiling ? `${ds.latestFiling.form} filed ${date(ds.latestFiling.filed)}, period to ${date(ds.latestFiling.reportDate)}` : '-'} · {ds.identity.sicDescription}
        </p>
        {!version && <p className="mt-2 text-[11px] font-semibold text-caution uppercase tracking-wide">Working draft - not a recorded decision. Save a version to record one.</p>}
      </header>

      {!ds.route.supported && (
        <p className="mt-3 border border-bad/40 bg-material-bg px-3 py-2">
          <b>{ds.route.label}: not valued by this release.</b> {ds.route.reason}
        </p>
      )}

      {/* Decision */}
      <section className="avoid-break mt-4 border border-ink/70 p-3">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <p className="font-serif text-2xl">{d.choice ? d.choice.toUpperCase() : 'NO DECISION'}</p>
          <p className="text-[12px]">{recordedLabel ?? status.label}</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-2 text-[12px]">
          <Pair label="Entry">{d.choice === 'buy' ? (d.entryHigh ? `${d.entryLow ? `${perShare(d.entryLow)}–` : 'up to '}${perShare(d.entryHigh)}` : '-') : a.entryPrice ? `${perShare(a.entryPrice)} (assessed)` : '-'}</Pair>
          <Pair label="Size">
            {pct(d.sizePct ?? draft.fit.positionPct, 2)}{' '}
            {fit.positionValue !== null
              ? isLive
                ? `· ${lm((d.sizePct ?? draft.fit.positionPct ?? 0) * (live?.total ?? 0))}`
                : `· ${money((d.sizePct ?? draft.fit.positionPct ?? 0) * portfolio.totalSize, { ccy })}`
              : ''}
          </Pair>
          <Pair label={`${isLive ? 'Portfolio · bucket' : 'Sleeve'}${d.choice === 'buy' ? ' · funding' : ''}`}>
            {isLive
              ? `Live · ${draft.fit.bucket ? (draft.fit.bucket === 'core' ? 'Core' : 'Opportunistic') : 'no bucket'}`
              : draft.fit.sleeve ? draft.fit.sleeve[0].toUpperCase() + draft.fit.sleeve.slice(1) : '-'}
            {d.choice === 'buy' ? ` · ${d.fundingSource?.trim() || 'funding not stated'}` : ''}
          </Pair>
          <Pair label="Owner · next review">
            {d.owner || '-'} · {d.nextReview ? date(d.nextReview) : '-'}
          </Pair>
        </div>
        <Pair label="Reasons"><Text a={ans.reasons} /></Pair>
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Unresolved questions"><Text a={ans.unresolved} /></Pair>
          {d.choice === 'watch' && <Pair label="What would make it investable"><Text a={ans.watchConditions} /></Pair>}
        </div>
        <Pair label="Agreement">
          {version ? (
            <p>
              {portfolio.members.map((m) => {
                const s = latestStance.get(m.name);
                return (
                  <span key={m.name} className="mr-4">
                    {m.name}: <b>{s ? s.stance : 'pending'}</b>
                    {s ? ` (${date(s.recorded_at)})` : ''}
                    {s?.comment ? ` - ${s.comment}` : ''}
                  </span>
                );
              })}
            </p>
          ) : (
            <p className="text-muted">Recorded only against a saved version.</p>
          )}
        </Pair>
      </section>

      <Block n={1} title={q('what').title}>
        <Pair label={f('what', 'business').label}><Text a={ans.business} /></Pair>
        <Pair label={f('what', 'risks').label}><Text a={ans.risks} /></Pair>
        <Pair label={f('what', 'sleeveRationale').label}><Text a={ans.sleeveRationale} /></Pair>
      </Block>

      <Block n={2} title={q('why').title}>
        <Pair label="Thesis"><Text a={ans.thesis} /></Pair>
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Return drivers"><Text a={ans.drivers} /></Pair>
          <Pair label="Why now"><Text a={ans.whyNow} /></Pair>
        </div>
        <Pair label="Versus an index or alternative"><Text a={ans.vsAlternatives} /></Pair>
      </Block>

      <Block n={3} title={q('know').title}>
        <Pair label="Evidence (primary sources)"><Text a={ans.evidence} /></Pair>
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Assumptions (not facts)"><Text a={ans.assumptions} /></Pair>
          <Pair label="Unanswered questions"><Text a={ans.unknowns} /></Pair>
        </div>
        <Pair label="Needed before investing"><Text a={ans.neededBeforeInvesting} /></Pair>
      </Block>

      <Block n={4} title={q('price').title}>
        {ds.route.supported ? (
          <>
            <table className="w-full text-[12px] mb-2">
              <tbody>
                <tr className="border-b border-rule">
                  <td className="py-0.5 text-muted">Price / entry</td>
                  <td className="text-right num">{an.price.ok ? perShare(an.price.value.value) : '-'} / {a.entryPrice ? perShare(a.entryPrice) : '-'}</td>
                  <td className="pl-6 text-muted">Reported → working EPS ({an.earnings.reportedEps.ok ? an.earnings.reportedEps.value.period : ''})</td>
                  <td className="text-right num">
                    {an.earnings.reportedEps.ok ? perShare(an.earnings.reportedEps.value.value) : '-'} → {an.earnings.working.ok ? perShare(an.earnings.working.value.workingEps) : '-'}
                  </td>
                </tr>
{an.financial ? (
                  <>
                    <tr className="border-b border-rule">
                      <td className="py-0.5 text-muted">{an.financial.kind === 'bank' ? 'Return on tangible equity (latest · five-year average)' : 'Return on equity (latest · five-year average)'}</td>
                      <td className="text-right num">
                        {(() => { const y = an.financial.years.at(-1); const v = an.financial.kind === 'bank' ? y?.rote : y?.roe; return v == null ? '-' : pct(v, 1); })()} ·{' '}
                        {(() => { const h = an.financial.kind === 'bank' ? an.financial.avgRote : an.financial.avgRoe; return h === null ? '-' : pct(h, 1); })()}
                      </td>
                      <td className="pl-6 text-muted">Price to book · price to tangible book</td>
                      <td className="text-right num">
                        {an.financial.priceToBook.ok ? `${an.financial.priceToBook.value.toFixed(2)}×` : '-'} · {an.financial.priceToTangibleBook.ok ? `${an.financial.priceToTangibleBook.value.toFixed(2)}×` : '-'}
                      </td>
                    </tr>
                    <tr className="border-b border-rule">
                      <td className="py-0.5 text-muted">Price implies a sustained return on equity of</td>
                      <td className="text-right num">{an.financial.impliedRoe.ok ? pct(an.financial.impliedRoe.value) : '-'}</td>
                      <td className="pl-6 text-muted">Justified multiple · value per share ({a.fin ? `return ${pct(a.fin.roe)}, cost of equity ${pct(a.fin.costOfEquity)}, growth ${pct(a.fin.growth)}` : 'defaults'})</td>
                      <td className="text-right num">
                        {an.financial.justifiedMultiple.ok ? `${an.financial.justifiedMultiple.value.toFixed(2)}×` : '-'} · {an.financial.impliedValue.ok ? perShare(an.financial.impliedValue.value, 0) : '-'}
                      </td>
                    </tr>
                  </>
                ) : (
                  <>
                <tr className="border-b border-rule">
                  <td className="py-0.5 text-muted">Starting unlevered cash flow ({an.cashFlow.period})</td>
                  <td className="text-right num">{an.cashFlow.base.ok ? money(an.cashFlow.base.value) : '-'}</td>
                  <td className="pl-6 text-muted">P/E on working EPS · FCF yield</td>
                  <td className="text-right num">
                    {an.multiples[1].value.ok ? `${an.multiples[1].value.value.toFixed(1)}×` : '-'} · {an.multiples[3].value.ok ? pct(an.multiples[3].value.value) : '-'}
                  </td>
                </tr>
                <tr className="border-b border-rule">
                  <td className="py-0.5 text-muted">Price implies initial cash-flow growth of</td>
                  <td className="text-right num">{an.reverse.atPrice.ok ? pct(an.reverse.atPrice.value) : '-'}</td>
                  <td className="pl-6 text-muted">
                    DCF modelled value (WACC {an.wacc.ok ? pct(an.wacc.value.wacc, 1) : '-'}±1, terminal {pct(a.terminalGrowth)}±0.5)
                  </td>
                  <td className="text-right num">{range ? `${perShare(range.lo, 0)}–${perShare(range.hi, 0)}` : '-'}</td>
                </tr>
                                </>
                )}
              </tbody>
            </table>
            {!an.financial && (
              <p className="text-[10.5px] text-muted mb-1">Cash-flow basis - includes: {an.cashFlow.includes.join(' ')} Excludes: {an.cashFlow.excludes.join(' ')}</p>
            )}
            <table className="w-full text-[12px] mb-2">
              <thead>
                <tr className="border-b border-ink/60 text-[10.5px] text-muted">
                  <th className="text-left font-medium">{a.horizonYears}-year case ({an.scenarios.metricLabel})</th>
                  <th className="text-right font-medium">Growth</th>
                  <th className="text-right font-medium">Exit multiple</th>
                  <th className="text-right font-medium">Exit price</th>
                  <th className="text-right font-medium">Return at price</th>
                  <th className="text-right font-medium">Return at entry</th>
                </tr>
              </thead>
              <tbody>
                {(['bear', 'base', 'bull'] as CaseName[]).map((c) => {
                  const r = an.scenarios.cases[c];
                  return (
                    <tr key={c} className="border-b border-rule">
                      <td className="py-0.5 capitalize">
                        {c}
                        {a.scenarios[c].narrative ? <span className="text-muted normal-case"> - {a.scenarios[c].narrative}</span> : ''}
                      </td>
                      <td className="text-right num">{pct(a.scenarios[c].growth)}</td>
                      <td className="text-right num">{a.scenarios[c].exitMultiple}×</td>
                      <td className="text-right num">{r.exitPrice.ok ? perShare(r.exitPrice.value, 0) : '-'}</td>
                      <td className="text-right num">{r.returnAtPrice.ok ? pct(r.returnAtPrice.value, 1, true) : '-'}</td>
                      <td className="text-right num font-semibold">{r.returnAtEntry.ok ? pct(r.returnAtEntry.value, 1, true) : '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[10.5px] text-muted mb-2">
              Hurdle {pct(a.requiredReturn)} a year. The bear case is a plausible adverse outcome, not the maximum loss.
              {!a.reviewed.scenarios || !a.reviewed.cashFlow ? ' Some assumptions are still unreviewed defaults.' : ''}
            </p>
          </>
        ) : (
          <p className="text-muted mb-2">No valuation: {ds.route.label}.</p>
        )}
        <Pair label="Sustainable earnings and cash generation"><Text a={ans.sustainableEarnings} /></Pair>
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Bear, base and bull"><Text a={ans.scenarioView} /></Pair>
          <Pair label="What the price assumes"><Text a={ans.marketImplied} /></Pair>
        </div>
      </Block>

      <Block n={5} title={q('mind').title}>
        <Pair label="What would weaken or break the thesis"><Text a={ans.breakers} /></Pair>
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Monitoring"><Text a={ans.monitoring} /></Pair>
          <Pair label="Review triggers (prompt a review, not a trade)"><Text a={ans.triggers} /></Pair>
        </div>
      </Block>

      <Block n={6} title={q('fit').title}>
        {isLive ? (
          <p className="text-[12px] mb-2">
            Assessed for the live portfolio{live ? ` (${lm(live.total)} at ${date(live.asOf)})` : ''}. {pct(draft.fit.positionPct, 2)} of the portfolio
            {fit.positionValue !== null ? ` = ${lm(fit.positionValue)}` : ''}
            {lv ? `: ${pct(lv.shareAfter)} of the portfolio after purchase. Cash ${lm(lv.cash)}${lv.cashAfter !== null ? `, ${lm(lv.cashAfter)} if paid from cash` : ''}.` : '.'}
            {draft.fit.bucket ? ` ${draft.fit.bucket === 'core' ? 'Core' : 'Opportunistic'} bucket.` : ' No bucket chosen.'} Portfolio impact - bear case {pct(fit.bearImpactPct, 2, true)}; {pct(portfolio.stressDrawdown, 0)} fall {pct(fit.stressImpactPct, 2, true)}.
            {' '}
            {fit.breaches.length ? <b className="text-bad">Breaks the portfolio rules: {fit.breaches.join(' ')}</b> : fit.positionValue ? 'Within the portfolio rules.' : ''}
            {fit.notes.length ? ` ${fit.notes.join(' ')}` : ''}
          </p>
        ) : (
          <>
        <p className="text-[12px] mb-2">
          {pct(draft.fit.positionPct, 2)} of a {money(portfolio.totalSize, { ccy })} portfolio
          {fit.positionValue !== null ? ` = ${money(fit.positionValue, { ccy })}` : ''}
          {portfolio.fxPerUsd && fit.positionValue !== null ? ` (≈ ${money(fit.positionValue / portfolio.fxPerUsd)} at ${portfolio.fxPerUsd} ${ccy}/USD)` : ''}. Sleeve{' '}
          {draft.fit.sleeve ?? '-'}: target {pct(fit.sleeveTarget, 0)}, after purchase {pct(fit.sleeveAfter)}. Total exposure incl. ETFs {pct(fit.totalExposurePct)}. Portfolio impact - bear case{' '}
          {pct(fit.bearImpactPct, 2, true)}; {pct(portfolio.stressDrawdown, 0)} fall {pct(fit.stressImpactPct, 2, true)}.
          {fit.empty ? ' No holdings entered yet.' : ''}
        </p>
        <p className="text-[12px] mb-2">
          IPS limits:{' '}
          {fit.limitsSet
            ? `single company ${pf.limits.maxPositionPct === null ? 'not set' : `≤ ${pct(pf.limits.maxPositionPct, 1)}`}, sector/theme ${pf.limits.maxSectorPct === null ? 'not set' : `≤ ${pct(pf.limits.maxSectorPct, 1)}`}${fit.sectorAfterPct !== null && fit.positionValue ? ` (${fit.sectorLabel} after purchase ${pct(fit.sectorAfterPct)})` : ''}. `
            : 'not set. '}
          {fit.breaches.length ? <b className="text-bad">Exceeds: {fit.breaches.join(' ')}</b> : fit.limitsSet ? 'Within the limits that are set.' : ''}
        </p>
          </>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <Pair label="Overlap and concentration"><Text a={ans.concentrationNotes} /></Pair>
          <Pair label="Future funding commitments"><Text a={ans.fundingCommitments} required={false} /></Pair>
        </div>
      </Block>

      <footer className="avoid-break mt-6 pt-2 border-t border-rule-strong text-[10.5px] text-muted space-y-1">
        {open.length > 0 && (
          <p>
            <b className="text-ink-2">Outstanding at {version ? 'save' : 'print'}:</b> {open.map((g) => g.message).join(' · ')}
          </p>
        )}
        <p>
          <b className="text-ink-2">Data caveats:</b>{' '}
          {ds.flags.filter((x) => x.severity !== 'info').map((x) => x.message).join(' ') || 'None material.'}
        </p>
        <p>
          <b className="text-ink-2">Sources:</b> {ds.sources.map((s) => s.label).join('; ')}. Figures from SEC XBRL filings; prices from {ds.price.provider}. Company data read {date(ds.builtAt, true)}.
          Calculations are deterministic code; AI drafts are marked and every quoted claim was checked against the filing text.
        </p>
        {version?.note && <p>Version note: {version.note}</p>}
      </footer>
    </article>
  );
}
