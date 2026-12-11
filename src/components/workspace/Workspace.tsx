'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { bookOf, gaps as computeGaps, isAnswered, QUESTIONS, statusOf, type Choice, type FitBook, type LiveBucket, type Sleeve } from '@/lib/assessment';
import { WorkspaceProvider, useWs, type WorkspaceInit, type VersionSummary } from './context';
import { AiDraftBar, QuestionBlock, questionById } from './Questions';
import { EarningsSection } from './Earnings';
import { CashSection } from './Cash';
import { ValuationSection } from './Valuation';
import { dcfRange } from '@/lib/calc/summary';
import { BalanceSection } from './Balance';
import { FinancialBalanceNote, FinancialsSection, PriceToBookSection } from './Financials';
import { Calc, Card, cx, Flags, Legend, NumInput, SectionTitle, Segmented, Unavailable } from '../ui';
import { date, displayName, money, pct, perShare, relative } from '../format';

export function Workspace({ init }: { init: WorkspaceInit }) {
  return (
    <WorkspaceProvider init={init}>
      <Inner />
    </WorkspaceProvider>
  );
}

type View =
  | 'overview'
  | `q-${string}`
  | 'n-earnings' | 'n-cash' | 'n-scenarios' | 'n-dcf' | 'n-balance' | 'n-sources'
  | 'versions';

const QUESTION_VIEWS = QUESTIONS.map((q) => ({ id: `q-${q.id}` as View, label: q.title, short: `${q.n}. ${q.short}`, q }));
const NUMBER_VIEWS: { id: View; label: string }[] = [
  { id: 'n-earnings', label: 'Earnings' },
  { id: 'n-cash', label: 'Cash flow' },
  { id: 'n-scenarios', label: 'Return scenarios' },
  { id: 'n-dcf', label: 'DCF' },
  { id: 'n-balance', label: 'Balance sheet' },
  { id: 'n-sources', label: 'Sources & caveats' },
];
const ORDER: View[] = ['overview', ...QUESTION_VIEWS.map((v) => v.id), ...NUMBER_VIEWS.map((v) => v.id), 'versions'];
const LABEL: Record<string, string> = {
  overview: 'Overview',
  versions: 'Save & review',
  ...Object.fromEntries(QUESTION_VIEWS.map((v) => [v.id, v.short])),
  ...Object.fromEntries(NUMBER_VIEWS.map((v) => [v.id, v.label])),
};
/** Banks and insurers: cash flow and DCF give way to their own figures and price to book. */
function numberLabel(id: View, financial?: 'bank' | 'insurer'): string {
  if (financial && id === 'n-cash') return financial === 'bank' ? 'Bank figures' : 'Insurer figures';
  if (financial && id === 'n-dcf') return 'Price to book';
  return LABEL[id];
}

// Older links and the outstanding-items list point at section anchors; map them to views.
const ALIAS: Record<string, View> = {
  top: 'overview',
  'w-earnings': 'n-earnings',
  'w-cash': 'n-cash',
  'w-valuation': 'n-scenarios',
  'w-dcf': 'n-dcf',
  'w-balance': 'n-balance',
  'w-sources': 'n-sources',
};
const toView = (hash: string): View => {
  const h = hash.replace(/^#/, '');
  if (ALIAS[h]) return ALIAS[h];
  return (ORDER as string[]).includes(h) ? (h as View) : 'overview';
};

function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>('overview');
  useEffect(() => {
    const sync = () => {
      setView(toView(location.hash));
      window.scrollTo({ top: 0 });
    };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return [view, (v) => { location.hash = v; }];
}

function recorded(versions: VersionSummary[], members: { name: string }[]) {
  for (const v of versions) {
    if (!v.decision) continue;
    const latest = new Map<string, string>();
    for (const s of v.signoffs) latest.set(s.member, s.stance);
    const agreed = [...latest].filter(([, s]) => s === 'agree').map(([m]) => m);
    if (members.length && members.every((m) => agreed.includes(m.name))) return { choice: v.decision, agreedBy: agreed, version: v.version_no };
  }
  return null;
}

/** Unanswered required fields per question, for the menu. */
function openCount(qid: string, answers: ReturnType<typeof useWs>['edit']['answers']) {
  const q = QUESTIONS.find((x) => `q-${x.id}` === qid)!;
  return q.fields.filter((f) => f.required && !isAnswered(answers[f.id])).length;
}

function Inner() {
  const ws = useWs();
  const { ds, an, edit, save, versions, portfolio, fit } = ws;
  const [view, go] = useView();
  const rec = useMemo(() => recorded(versions, portfolio.members), [versions, portfolio.members]);
  const status = statusOf({ schema: 1, dataset: ds, ...edit }, an, rec, fit);
  const gaps = useMemo(() => computeGaps({ schema: 1, dataset: ds, ...edit }, an, fit), [ds, edit, an, fit]);
  const idx = ORDER.indexOf(view);
  const prev = idx > 0 ? ORDER[idx - 1] : null;
  const next = idx < ORDER.length - 1 ? ORDER[idx + 1] : null;

  const navItem = (id: View, label: React.ReactNode, extra?: React.ReactNode) => (
    <a
      key={id}
      href={`#${id}`}
      className={cx('flex items-center justify-between gap-2 px-2.5 py-1.5 rounded text-sm', view === id ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-card hover:text-ink')}
    >
      <span className="truncate">{label}</span>
      {extra}
    </a>
  );

  return (
    <div className="px-4 sm:px-6 xl:px-10">
      <IdentityBar status={status} />
      <div className="grid lg:grid-cols-[14rem_1fr] gap-8 lg:gap-12">
        <nav className="hidden lg:block no-print">
          <div className="sticky top-16 py-6 space-y-5">
            <div>{navItem('overview', 'Overview')}</div>
            <div>
              <p className="px-2.5 mb-1 text-[11px] uppercase tracking-wider text-muted">The seven questions</p>
              {QUESTION_VIEWS.map((v) => {
                const n = openCount(v.id, edit.answers);
                return navItem(
                  v.id,
                  v.short,
                  n === 0 ? <span className={cx('text-xs', view === v.id ? 'text-paper' : 'text-good')}>✓</span> : <span className={cx('text-[11px]', view === v.id ? 'text-paper/70' : 'text-muted')}>{n} open</span>,
                );
              })}
            </div>
            <div>
              <p className="px-2.5 mb-1 text-[11px] uppercase tracking-wider text-muted">Numbers</p>
              {NUMBER_VIEWS.map((v) => navItem(v.id, numberLabel(v.id, ds.route.financial)))}
            </div>
            <div>{navItem('versions', 'Save & review', versions.length ? <span className="text-[11px] opacity-70">v{versions[0].version_no}</span> : null)}</div>
            <p className="px-2.5 text-xs text-muted"><SaveIndicator /></p>
          </div>
        </nav>

        <div className="min-w-0 pb-24 pt-6">
          <label className="lg:hidden block mb-4 no-print">
            <span className="sr-only">Section</span>
            <select className="w-full bg-card border border-rule-strong rounded px-3 py-2 text-sm" value={view} onChange={(e) => go(e.target.value as View)}>
              {ORDER.map((v) => <option key={v} value={v}>{numberLabel(v, ds.route.financial)}</option>)}
            </select>
          </label>

          {view === 'overview' && <Overview gaps={gaps} status={status} />}
          {view === 'q-what' && <QuestionBlock q={questionById('what')} before={<><SleevePicker /><div className="my-3"><AiDraftBar /></div></>} />}
          {view === 'q-why' && <QuestionBlock q={questionById('why')} />}
          {view === 'q-know' && <QuestionBlock q={questionById('know')} before={<KnowHints />} />}
          {view === 'q-price' && <QuestionBlock q={questionById('price')} before={<PriceSummary />} />}
          {view === 'q-mind' && <QuestionBlock q={questionById('mind')} before={<MindNote />} />}
          {view === 'q-fit' && <QuestionBlock q={questionById('fit')} before={<FitPanel />} />}
          {view === 'q-decision' && <QuestionBlock q={questionById('decision')} before={<DecisionPanel />} />}
          {view.startsWith('n-') && <div className="mb-4"><Legend /></div>}
          {view === 'n-earnings' && <EarningsSection />}
          {view === 'n-cash' && (ds.route.financial ? <FinancialsSection /> : <CashSection />)}
          {view === 'n-scenarios' && <ValuationSection part="scenarios" />}
          {view === 'n-dcf' && (ds.route.financial ? <PriceToBookSection /> : <ValuationSection part="dcf" />)}
          {view === 'n-balance' && (ds.route.financial ? <FinancialBalanceNote /> : <BalanceSection />)}
          {view === 'n-sources' && <SourcesSection />}
          {view === 'versions' && <VersionsPanel />}

          <div className="mt-10 pt-4 border-t border-rule flex justify-between gap-4 no-print">
            {prev ? <a href={`#${prev}`} className="text-sm text-ink-2 hover:text-ink">← {numberLabel(prev, ds.route.financial)}</a> : <span />}
            {next ? <a href={`#${next}`} className="text-sm px-4 py-2 rounded bg-ink text-paper">{numberLabel(next, ds.route.financial)} →</a> : null}
          </div>
        </div>
      </div>
      {save.state === 'conflict' || save.state === 'error' ? (
        <div className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-6 sm:max-w-md z-40 bg-material-bg border border-bad/40 rounded p-3 text-sm shadow-lg">
          {save.message}{' '}
          <button className="underline" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Overview({ gaps, status }: { gaps: ReturnType<typeof computeGaps>; status: ReturnType<typeof statusOf> }) {
  const { ds, an, edit } = useWs();
  const a = edit.assumptions;
  const material = gaps.filter((g) => g.severity === 'material');
  const answered = QUESTIONS.flatMap((q) => q.fields.filter((f) => f.required)).filter((f) => isAnswered(edit.answers[f.id])).length;
  const required = QUESTIONS.flatMap((q) => q.fields.filter((f) => f.required)).length;
  const base = an.scenarios.cases.base;
  const range = dcfRange(an.sensitivity);
  const dataMaterial = ds.flags.filter((f) => f.severity === 'material');
  const fig = (label: string, value: React.ReactNode, sub: React.ReactNode, href: View) => (
    <a href={`#${href}`} className="block rounded border border-rule bg-card p-4 hover:border-rule-strong">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-serif text-2xl mt-1">{value}</p>
      <p className="text-xs text-muted mt-1">{sub}</p>
    </a>
  );

  if (!ds.route.supported) return <UnsupportedPanel />;

  return (
    <div className="space-y-8">
      <section>
        <h2 className="font-serif text-2xl">Where we are</h2>
        <p className="text-sm text-ink-2 mt-1">
          {answered} of {required} answers written · {material.length ? `${material.length} material item${material.length > 1 ? 's' : ''} outstanding` : status.label}
        </p>
        {material.length > 0 && (
          <ul className="mt-3 space-y-1.5 text-sm">
            {material.slice(0, 5).map((g, i) => (
              <li key={i}>
                <a href={`#${g.anchor}`} className="hover:underline">
                  <span className="text-muted">{g.where}:</span> {g.message}
                </a>
              </li>
            ))}
            {material.length > 5 && <li className="text-xs text-muted">and {material.length - 5} more - each question in the menu shows what is open.</li>}
          </ul>
        )}
      </section>

      <section>
        <h2 className="font-serif text-2xl mb-3">The numbers in brief</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {fig('Price', an.price.ok ? perShare(an.price.value.value) : '-', a.entryPrice ? `We are testing an entry at ${perShare(a.entryPrice)}` : 'No entry price set yet', 'n-scenarios')}
          {an.financial?.earningsExGains.ok
            ? (() => {
                const e = an.financial.earningsExGains.value;
                return fig(
                  'Earnings excluding investment gains',
                  perShare(e.perShare),
                  <>{e.pe !== null ? `P/E ${e.pe.toFixed(1)}× · ` : ''}{e.label}, gains taxed at 21% (estimate) · GAAP {an.earnings.reportedEps.ok ? perShare(an.earnings.reportedEps.value.value) : '-'} includes gains</>,
                  'n-cash',
                );
              })()
            : fig('Working EPS', <Calc m={an.earnings.working} render={(v) => perShare(v.workingEps)} />, <>P/E <Calc m={an.multiples[1].value} render={(v) => `${v.toFixed(1)}×`} /> · reported {an.earnings.reportedEps.ok ? perShare(an.earnings.reportedEps.value.value) : '-'}</>, 'n-earnings')}
          {an.financial ? (
            <>
              {fig(
                an.financial.kind === 'bank' ? 'Return on tangible equity' : 'Return on equity',
                (() => {
                  const y = an.financial.years.at(-1);
                  const v = an.financial.kind === 'bank' ? y?.rote : y?.roe;
                  return v === null || v === undefined ? '-' : pct(v, 1);
                })(),
                `${an.financial.years.at(-1)?.label ?? ''} · five-year average ${(() => { const h = an.financial.kind === 'bank' ? an.financial.avgRote : an.financial.avgRoe; return h === null ? '-' : pct(h, 1); })()}`,
                'n-cash',
              )}
              {fig(`Base case, ${a.horizonYears} years`, <Calc m={base.returnAtEntry.ok ? base.returnAtEntry : base.returnAtPrice} render={(v) => `${pct(v, 1, true)} a year`} />, `${base.returnAtEntry.ok ? 'at our entry price' : 'at the current price'} · hurdle ${pct(a.requiredReturn, 0)}${a.reviewed.scenarios ? '' : ' · defaults'}`, 'n-scenarios')}
              {fig(
                a.fin?.tangible ?? an.financial.kind === 'bank' ? 'Price to tangible book' : 'Price to book',
                <Calc m={a.fin?.tangible ?? an.financial.kind === 'bank' ? an.financial.priceToTangibleBook : an.financial.priceToBook} render={(v) => `${v.toFixed(2)}×`} />,
                <>justified <Calc m={an.financial.justifiedMultiple} render={(v) => `${v.toFixed(2)}×`} /> · value <Calc m={an.financial.impliedValue} render={(v) => perShare(v, 0)} /></>,
                'n-dcf',
              )}
              {fig('What the price implies', <Calc m={an.financial.impliedRoe} render={(v) => `${pct(v, 1)} return on equity`} />, 'sustained, at our cost of equity and growth', 'n-dcf')}
            </>
          ) : (
            <>
              {fig('Starting cash flow', <Calc m={an.cashFlow.base} render={(v) => money(v)} />, `${an.cashFlow.period} · unlevered${a.reviewed.cashFlow ? '' : ' · not yet reviewed'}`, 'n-cash')}
              {fig(`Base case, ${a.horizonYears} years`, <Calc m={base.returnAtEntry.ok ? base.returnAtEntry : base.returnAtPrice} render={(v) => `${pct(v, 1, true)} a year`} />, `${base.returnAtEntry.ok ? 'at our entry price' : 'at the current price'} · hurdle ${pct(a.requiredReturn, 0)}${a.reviewed.scenarios ? '' : ' · defaults'}`, 'n-scenarios')}
              {fig('What the price implies', <Calc m={an.reverse.atPrice} render={(v) => `${pct(v, 0)} growth`} />, 'initial cash-flow growth, from the reverse DCF', 'n-dcf')}
              {fig('DCF range', range ? `${perShare(range.lo, 0)}–${perShare(range.hi, 0)}` : '-', 'modelled value per share, not a verdict', 'n-dcf')}
            </>
          )}
        </div>
      </section>

      {dataMaterial.length > 0 && (
        <section>
          <h2 className="font-serif text-2xl mb-3">Read before relying on the numbers</h2>
          <Flags flags={dataMaterial} />
          <a href="#n-sources" className="src text-xs mt-2 inline-block">All caveats and sources →</a>
        </section>
      )}

      <AiDraftBar />
    </div>
  );
}

function SaveIndicator() {
  const { save } = useWs();
  const label = { saved: 'All changes saved', saving: 'Saving…', unsaved: 'Unsaved changes', conflict: 'Conflict - not saved', error: 'Save failed' }[save.state];
  return (
    <span className={cx(save.state === 'conflict' || save.state === 'error' ? 'text-bad' : save.state === 'saved' ? 'text-muted' : 'text-caution')}>
      {label}
      {save.state === 'saved' && save.lastSavedAt ? ` · ${relative(save.lastSavedAt)}` : ''}
    </span>
  );
}

function IdentityBar({ status }: { status: ReturnType<typeof statusOf> }) {
  const { ds, an, id, flush } = useWs();
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);
  const p = ds.price;
  const id_ = ds.identity;
  async function refresh() {
    if (!(await flush())) return;
    setRefreshing(true);
    const res = await fetch(`/api/assessments/${id}/refresh`, { method: 'POST' });
    if (res.ok) location.reload();
    else {
      setRefreshing(false);
      alert((await res.json()).error ?? 'Refresh failed');
    }
  }
  async function archive() {
    if (!confirm('Remove this assessment from the list? Nothing is deleted: it moves to "Removed" on the Assessments page and can be restored.')) return;
    await flush();
    const res = await fetch(`/api/assessments/${id}/archive`, { method: 'POST' });
    if (res.ok) router.push('/assessments');
  }
  return (
    <div id="top" className="pt-6 pb-4 border-b border-rule">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="min-w-0 mr-auto">
          <h1 className="font-serif text-3xl text-ink leading-tight">
            <Link href={`/companies/${encodeURIComponent(id_.ticker)}`} className="hover:underline underline-offset-4" title="Open the company page">{displayName(id_.name)}</Link> <span className="text-lg text-muted font-sans font-normal">{id_.ticker}</span>
          </h1>
          <p className="text-xs text-muted mt-1">
            {an.price.ok ? (
              <span className={cx(p.stale && !an.price.value.manual && 'text-caution')} title={p.providerNote}>
                <span className="text-ink num text-sm">{perShare(an.price.value.value)}</span>{' '}
                {an.price.value.manual ? 'entered manually' : `at ${date(p.asOf, true)} (${p.provider.replace(' chart API', '')})`}
                {p.stale && !an.price.value.manual ? ` - ${p.staleReason}` : ''}
              </span>
            ) : (
              <span className="text-bad">No current price</span>
            )}
            {ds.latestFiling && (
              <>
                {' · '}
                <a className="src" href={ds.latestFiling.url} target="_blank" rel="noreferrer">
                  latest filing {ds.latestFiling.form}, {date(ds.latestFiling.filed)}
                </a>
              </>
            )}
          </p>
        </div>
        <span
          className={cx(
            'text-sm font-medium px-2.5 py-1 rounded',
            status.code === 'gaps' && 'bg-caution-bg text-caution',
            status.code === 'ready' && 'bg-card border border-good/40 text-good',
            status.code === 'decided' && 'bg-ink text-paper',
            status.code === 'unsupported' && 'bg-material-bg text-bad',
          )}
        >
          {status.label}
        </span>
        <div className="flex items-center gap-2 no-print">
          <Link href={`/a/${id}/review`} className="text-sm px-3 py-1.5 rounded bg-ink text-paper" onClick={() => void flush()}>
            Review page
          </Link>
          <details className="relative">
            <summary className="list-none cursor-pointer text-sm px-2.5 py-1.5 rounded border border-rule text-ink-2 hover:text-ink">More ▾</summary>
            <div className="absolute right-0 mt-1 w-64 bg-card border border-rule rounded shadow-lg p-1 z-40 text-sm">
              <button onClick={refresh} disabled={refreshing} className="block w-full text-left px-3 py-2 rounded hover:bg-paper">
                {refreshing ? 'Refreshing…' : ds.origin ? 'Refresh price' : 'Refresh filings and price'}
                <span className="block text-[11px] text-muted">
                  {ds.origin ? 'Figures from the uploaded annual report; to update them, upload the newer report on the Assessments page.' : `Data read ${relative(ds.builtAt)}`}
                </span>
              </button>
              {ds.origin ? (
                id_.edgarUrl ? (
                  <a href={id_.edgarUrl} target="_blank" rel="noreferrer" className="block px-3 py-2 rounded hover:bg-paper">
                    Annual report ↗
                    <span className="block text-[11px] text-muted">Read {date(ds.origin.extraction.readAt)} by {ds.origin.extraction.readBy.split('@')[0]}</span>
                  </a>
                ) : null
              ) : (
                <a href={id_.edgarUrl} target="_blank" rel="noreferrer" className="block px-3 py-2 rounded hover:bg-paper">
                  All SEC filings ↗
                  <span className="block text-[11px] text-muted">{id_.sicDescription ?? 'Industry not classified'} · CIK {id_.cik}</span>
                </a>
              )}
              <button onClick={archive} className="block w-full text-left px-3 py-2 rounded hover:bg-paper text-muted">
                Remove this assessment
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}

function UnsupportedPanel() {
  const { ds } = useWs();
  return (
    <div className="mt-6 bg-material-bg border border-bad/30 rounded p-5">
      <h2 className="font-serif text-xl text-ink">{ds.route.label}: not assessed by this release</h2>
      <p className="text-sm text-ink mt-2 max-w-3xl">{ds.route.reason}</p>
      {ds.route.futureMethod && <p className="text-sm text-ink-2 mt-2">What a future release would assess instead: {ds.route.futureMethod}</p>}
      <p className="text-xs text-muted mt-3">
        The qualitative questions below can still be answered and saved, and the reported financials are shown for reference. No valuation, scenario return or fair value is produced.
      </p>
    </div>
  );
}

function SleevePicker() {
  const { edit, setFit, portfolio, live } = useWs();
  const t = portfolio.targets;
  const book = bookOf(edit.fit);
  return (
    <div className="mb-2 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-ink-2 w-32">Assessing for</span>
        <Segmented<FitBook>
          ariaLabel="Portfolio"
          value={book}
          onChange={(v) => setFit({ book: v })}
          options={[
            { value: 'live', label: 'Live portfolio' },
            { value: 'plan', label: 'The plan' },
          ]}
        />
        <span className="text-xs text-muted">Sets which portfolio the size, rules and fit are checked against.</span>
      </div>
      {book === 'plan' ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 w-32">Proposed sleeve</span>
          <Segmented<Sleeve | 'none'>
            ariaLabel="Sleeve"
            value={edit.fit.sleeve ?? 'none'}
            onChange={(v) => setFit({ sleeve: v === 'none' ? null : v })}
            options={[
              { value: 'none', label: 'Not chosen' },
              { value: 'core', label: `Core (${pct(t.core, 0)})` },
              { value: 'active', label: `Active (${pct(t.active, 0)})` },
              { value: 'asymmetric', label: `Asymmetric (${pct(t.asymmetric, 0)})` },
            ]}
          />
          <span className="text-xs text-muted">Working targets from the plan, on the Playground page.</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-ink-2 w-32">Bucket</span>
          <Segmented<LiveBucket | 'none'>
            ariaLabel="Bucket"
            value={edit.fit.bucket ?? 'none'}
            onChange={(v) => setFit({ bucket: v === 'none' ? null : v })}
            options={[
              { value: 'none', label: 'Not chosen' },
              { value: 'core', label: 'Core' },
              { value: 'opportunistic', label: 'Opportunistic' },
            ]}
          />
          {!live && <span className="text-xs text-caution">Portfolio figures are unavailable right now.</span>}
        </div>
      )}
    </div>
  );
}

function KnowHints() {
  const { ds } = useWs();
  return (
    <p className="text-xs text-muted mb-2">
      Primary sources for this company:{' '}
      {ds.sources.slice(0, 3).map((s, i) => (
        <span key={s.url}>
          {i > 0 && ' · '}
          <a className="src" href={s.url} target="_blank" rel="noreferrer">
            {s.label}
          </a>
        </span>
      ))}
      . Keep facts (with source and date) apart from assumptions.
    </p>
  );
}

function MindNote() {
  return (
    <p className="text-xs text-ink-2 bg-card border border-rule rounded px-3 py-2 mb-2">
      A trigger prompts a review, not a trade. A falling share price alone is not a reason to buy more: reassess the case first.
    </p>
  );
}

function PriceSummary() {
  const { an, ds, edit } = useWs();
  const a = edit.assumptions;
  if (!ds.route.supported) return <Unavailable reason={`Not applied: ${ds.route.label}.`} />;
  const range = dcfRange(an.sensitivity);
  const w = an.earnings.working;
  const r = an.earnings.reportedEps;
  return (
    <Card className="mb-3" title="From the numbers" aside={<a href="#n-scenarios" className="src">change the assumptions →</a>}>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
        <div>
          <p className="text-xs text-muted">Current / entry price</p>
          <p className="num">
            <Calc m={an.price} render={(v) => perShare(v.value)} /> / {a.entryPrice ? <span className="field-input px-1">{perShare(a.entryPrice)}</span> : <span className="text-caution">not set</span>}
          </p>
        </div>
        {an.financial?.earningsExGains.ok ? (
          <div>
            <p className="text-xs text-muted">EPS excluding investment gains ({an.financial.earningsExGains.value.label})</p>
            <p>
              <span className="num">{perShare(an.financial.earningsExGains.value.perShare)}</span>
              {an.financial.earningsExGains.value.pe !== null && <span className="text-muted"> · P/E {an.financial.earningsExGains.value.pe.toFixed(1)}×</span>}
            </p>
          </div>
        ) : (
          <div>
            <p className="text-xs text-muted">EPS reported → working</p>
            <p>
              {r.ok ? <span className="num">{perShare(r.value.value)}</span> : '-'} → <Calc m={w} render={(v) => perShare(v.workingEps)} />
            </p>
          </div>
        )}
        {an.financial ? (
          <>
            <div>
              <p className="text-xs text-muted">{an.financial.basisLabel === 'tangible book value per share' ? 'Price to tangible book' : 'Price to book'} → justified</p>
              <p>
                <Calc m={an.financial.basisLabel === 'tangible book value per share' ? an.financial.priceToTangibleBook : an.financial.priceToBook} render={(v) => `${v.toFixed(2)}×`} /> →{' '}
                <Calc m={an.financial.justifiedMultiple} render={(v) => `${v.toFixed(2)}×`} />
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">Price implies a sustained return on equity of</p>
              <p><Calc m={an.financial.impliedRoe} render={(v) => pct(v)} /></p>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-xs text-muted">Starting unlevered cash flow ({an.cashFlow.period})</p>
              <p><Calc m={an.cashFlow.base} render={(v) => money(v)} /></p>
            </div>
            <div>
              <p className="text-xs text-muted">Price implies initial growth of</p>
              <p><Calc m={an.reverse.atPrice} render={(v) => pct(v)} /></p>
            </div>
          </>
        )}
      </div>
      <table className="w-full text-sm mt-4">
        <thead>
          <tr className="text-xs text-muted border-b border-rule">
            <th className="text-left font-medium py-1">{a.horizonYears}-year case</th>
            <th className="text-right font-medium">Growth</th>
            <th className="text-right font-medium">Exit multiple</th>
            <th className="text-right font-medium">Exit price</th>
            <th className="text-right font-medium">Return at current</th>
            <th className="text-right font-medium">Return at entry</th>
          </tr>
        </thead>
        <tbody>
          {(['bear', 'base', 'bull'] as const).map((c) => (
            <tr key={c} className="border-b border-rule/60">
              <td className="py-1 capitalize">{c}</td>
              <td className="text-right num">{pct(a.scenarios[c].growth)}</td>
              <td className="text-right num">{a.scenarios[c].exitMultiple}× {a.scenarioMetric === 'bvps' ? 'book' : ''}</td>
              <td className="text-right"><Calc m={an.scenarios.cases[c].exitPrice} render={(v) => perShare(v, 0)} /></td>
              <td className="text-right"><Calc m={an.scenarios.cases[c].returnAtPrice} render={(v) => pct(v, 1, true)} /></td>
              <td className="text-right"><Calc m={an.scenarios.cases[c].returnAtEntry} render={(v) => pct(v, 1, true)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted mt-2">
        {an.financial ? (
          <>Price-to-book value <Calc m={an.financial.impliedValue} render={(v) => `${perShare(v, 0)} a share`} />. </>
        ) : (
          <>DCF modelled value {range ? `${perShare(range.lo, 0)}–${perShare(range.hi, 0)} a share` : 'unavailable'} across ±1pt WACC and ±0.5pt terminal growth. </>
        )}
        Hurdle: {pct(a.requiredReturn)} a year. The bear case is not the maximum loss.
        {!a.reviewed.scenarios && <span className="text-caution"> Scenario inputs are still defaults.</span>}
      </p>
    </Card>
  );
}

function FitPanel() {
  const { edit } = useWs();
  return bookOf(edit.fit) === 'live' ? <LiveFitPanel /> : <PlanFitPanel />;
}

function LiveFitPanel() {
  const { fit, edit, setFit, live, portfolio, ds } = useWs();
  const lv = fit.live;
  const m = (n: number) => money(n, { ccy: live?.currency ?? 'GBP' });
  return (
    <Card className="mb-3" title="Position and fit: live portfolio" aside={<Link href="/portfolio" className="src">portfolio →</Link>}>
      {!live ? (
        <p className="text-sm text-caution">Portfolio figures are unavailable right now, so the size cannot be checked. Reload in a minute.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-6 items-end text-sm mb-4">
            <label>
              <span className="block text-xs text-muted mb-1">Proposed starting position</span>
              <NumInput ariaLabel="Position size" pct value={edit.fit.positionPct} onChange={(v) => setFit({ positionPct: v })} step={0.25} />
            </label>
            <div>
              <p className="text-xs text-muted">Amount</p>
              <p className="calc">{fit.positionValue !== null ? m(fit.positionValue) : '-'}</p>
              <p className="text-[11px] text-muted">of the {m(live.total)} portfolio, live</p>
            </div>
            <div>
              <p className="text-xs text-muted">{ds.identity.ticker} after purchase</p>
              <p className="calc">{lv?.shareAfter !== null && lv?.shareAfter !== undefined ? pct(lv.shareAfter) : '-'}</p>
              <p className="text-[11px] text-muted">cap {pct(live.rules.maxSingle, 0)} of the portfolio</p>
            </div>
            <div>
              <p className="text-xs text-muted">Cash: now / if paid from cash</p>
              <p className="calc">{m(live.cash)} / {lv?.cashAfter === null || lv?.cashAfter === undefined ? '-' : m(lv.cashAfter)}</p>
              <p className="text-[11px] text-muted">Floor {pct(live.rules.cashFloor, 0)}: {m(lv?.cashFloor ?? 0)}</p>
            </div>
          </div>
          <div className="mb-4 text-sm border border-rule rounded px-3 py-2">
            <p className="text-xs text-muted">
              Portfolio rules: at most {pct(live.rules.maxSingle, 0)} in one company at purchase · smallest trade {m(live.rules.minTrade)} · cash at least {pct(live.rules.cashFloor, 0)}. Change them on the portfolio page.
            </p>
            {fit.breaches.length > 0 ? (
              <ul className="mt-1 text-bad">{fit.breaches.map((b) => <li key={b}>Breaks a rule: {b}</li>)}</ul>
            ) : fit.positionValue ? (
              <p className="mt-1 text-good text-xs">Within the portfolio rules.</p>
            ) : null}
          </div>
          <div className="grid md:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted mb-1">Existing holding in {ds.identity.ticker}</p>
              {fit.directOverlap.length === 0 ? (
                <p className="text-ink-2">None.</p>
              ) : (
                <ul className="text-ink-2">{fit.directOverlap.map((h) => <li key={h.id}>{m(h.value)}</li>)}</ul>
              )}
              <p className="text-xs text-muted mt-1">Total after purchase: <span className="calc">{pct(fit.totalExposurePct)}</span> of the portfolio</p>
            </div>
            <div>
              <p className="text-xs text-muted mb-1">Downside impact on the portfolio</p>
              <p className="text-ink-2">Bear case at entry: <span className="calc">{pct(fit.bearImpactPct, 2, true)}</span> {fit.bearLossPct !== null && <span className="text-xs text-muted">(position {pct(fit.bearLossPct, 0, true)})</span>}</p>
              <p className="text-ink-2">Stress: position falls {pct(portfolio.stressDrawdown, 0)}: <span className="calc">{pct(fit.stressImpactPct, 2, true)}</span></p>
              <p className="text-[11px] text-muted">Neither is the maximum possible loss.</p>
            </div>
          </div>
        </>
      )}
      {fit.notes.length > 0 && <ul className="text-xs text-muted mt-3 list-disc pl-4">{fit.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </Card>
  );
}

function PlanFitPanel() {
  const { fit, edit, setFit, portfolio, ds } = useWs();
  const ccy = portfolio.baseCurrency;
  const fx = portfolio.fxPerUsd;
  return (
    <Card className="mb-3" title="Position and portfolio fit" aside={<Link href="/portfolio/playground" className="src">plan settings →</Link>}>
      <div className="flex flex-wrap gap-6 items-end text-sm mb-4">
        <label>
          <span className="block text-xs text-muted mb-1">Proposed starting position</span>
          <NumInput ariaLabel="Position size" pct value={edit.fit.positionPct} onChange={(v) => setFit({ positionPct: v })} step={0.25} />
        </label>
        <div>
          <p className="text-xs text-muted">Amount</p>
          <p className="calc">
            {fit.positionValue !== null ? money(fit.positionValue, { ccy }) : '-'}
            {fit.positionValue !== null && fx ? <span className="text-muted"> ≈ {money(fit.positionValue / fx)}</span> : null}
          </p>
          <p className="text-[11px] text-muted">of {money(portfolio.totalSize, { ccy })} planned{fx ? ` · ${fx} ${ccy}/USD (our input)` : ' · no FX rate set'}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Sleeve: target / now / after</p>
          <p className="calc">
            {edit.fit.sleeve ? `${pct(fit.sleeveTarget, 0)} / ${pct(fit.sleeveCurrent)} / ${fit.sleeveAfter === null ? '-' : pct(fit.sleeveAfter)}` : 'choose a sleeve under question 1'}
          </p>
        </div>
        <label>
          <span className="block text-xs text-muted mb-1">Sector / theme (match your holdings’ labels)</span>
          <input
            className="field-input px-2 py-1 text-sm w-56"
            value={edit.fit.sector ?? ''}
            placeholder={ds.identity.sicDescription ?? 'e.g. Technology'}
            onChange={(e) => setFit({ sector: e.target.value })}
            aria-label="Sector or theme"
          />
        </label>
      </div>
      <IpsLimits />
      <div className="grid md:grid-cols-3 gap-4 text-sm">
        <div>
          <p className="text-xs text-muted mb-1">Existing exposure to {ds.identity.ticker}</p>
          {fit.directOverlap.length === 0 && fit.etfOverlap.length === 0 ? (
            <p className="text-ink-2">None recorded.</p>
          ) : (
            <ul className="text-ink-2">
              {fit.directOverlap.map((h) => <li key={h.id}>Direct: {money(h.value, { ccy })}</li>)}
              {fit.etfOverlap.map((e) => <li key={e.holding.id}>{e.holding.name}: {pct(e.weight)} look-through ≈ <span className="calc">{money(e.exposure, { ccy })}</span></li>)}
            </ul>
          )}
          <p className="text-xs text-muted mt-1">Total exposure after purchase: <span className="calc">{pct(fit.totalExposurePct)}</span></p>
        </div>
        <div>
          <p className="text-xs text-muted mb-1">Largest sector/theme exposures after</p>
          <ul className="text-ink-2">{fit.sectorExposure.slice(0, 4).map((s) => <li key={s.sector}>{s.sector}: <span className="calc">{pct(s.pct)}</span></li>)}</ul>
        </div>
        <div>
          <p className="text-xs text-muted mb-1">Downside impact on the whole portfolio</p>
          <p className="text-ink-2">Bear case at entry: <span className="calc">{pct(fit.bearImpactPct, 2, true)}</span> {fit.bearLossPct !== null && <span className="text-xs text-muted">(position {pct(fit.bearLossPct, 0, true)})</span>}</p>
          <p className="text-ink-2">Stress: position falls {pct(portfolio.stressDrawdown, 0)}: <span className="calc">{pct(fit.stressImpactPct, 2, true)}</span></p>
          <p className="text-[11px] text-muted">Neither is the maximum possible loss.</p>
        </div>
      </div>
      {fit.notes.length > 0 && <ul className="text-xs text-muted mt-3 list-disc pl-4">{fit.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </Card>
  );
}

function IpsLimits() {
  const { fit, portfolio } = useWs();
  const l = portfolio.limits;
  return (
    <div className="mb-4 text-sm border border-rule rounded px-3 py-2">
      <p className="text-xs text-muted">
        IPS limits:{' '}
        {fit.limitsSet ? (
          <>
            single company {l.maxPositionPct === null ? 'not set' : `≤ ${pct(l.maxPositionPct, 1)}`} (incl. ETF look-through) · sector/theme{' '}
            {l.maxSectorPct === null ? 'not set' : `≤ ${pct(l.maxSectorPct, 1)}`}
          </>
        ) : (
          <span className="text-caution">not set yet - add them in Portfolio settings</span>
        )}
        {fit.sectorAfterPct !== null && fit.positionValue ? <> · {fit.sectorLabel} after purchase: <span className="calc">{pct(fit.sectorAfterPct)}</span></> : null}
      </p>
      {fit.breaches.length > 0 ? (
        <ul className="mt-1 text-bad">{fit.breaches.map((b) => <li key={b}>Exceeds limit: {b}</li>)}</ul>
      ) : fit.limitsSet && fit.positionValue ? (
        <p className="mt-1 text-good text-xs">Within the IPS limits that are set.</p>
      ) : null}
      {l.notes.trim() && <p className="mt-1 text-xs text-ink-2 whitespace-pre-wrap">Other rules: {l.notes}</p>}
    </div>
  );
}

function DecisionPanel() {
  const { edit, setDecision, portfolio } = useWs();
  const d = edit.decision;
  return (
    <div className="mb-3 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Choice | 'none'>
          ariaLabel="Decision"
          value={d.choice ?? 'none'}
          onChange={(v) => setDecision({ choice: v === 'none' ? null : v })}
          options={[
            { value: 'none', label: 'Undecided' },
            { value: 'buy', label: 'Buy' },
            { value: 'watch', label: 'Watch' },
            { value: 'pass', label: 'Pass' },
          ]}
        />
        <span className="text-xs text-muted">A decision is recorded only when a dated version is saved and each decision-maker records agreement.</span>
      </div>
      <div className="flex flex-wrap gap-6 text-sm items-end">
        {d.choice === 'buy' && (
          <>
            <label>
              <span className="block text-xs text-muted mb-1">Entry range (USD)</span>
              <span className="flex items-center gap-1">
                <NumInput ariaLabel="Entry low" value={d.entryLow} onChange={(v) => setDecision({ entryLow: v })} width="w-20" suffix="" />–
                <NumInput ariaLabel="Entry high" value={d.entryHigh} onChange={(v) => setDecision({ entryHigh: v })} width="w-20" suffix="" />
              </span>
            </label>
            <label>
              <span className="block text-xs text-muted mb-1">Size</span>
              <NumInput ariaLabel="Size" pct value={d.sizePct ?? edit.fit.positionPct} onChange={(v) => setDecision({ sizePct: v })} step={0.25} />
            </label>
            <label>
              <span className="block text-xs text-muted mb-1">Funding source</span>
              <input
                className="field-input px-2 py-1.5 text-sm w-72"
                value={d.fundingSource ?? ''}
                placeholder={bookOf(edit.fit) === 'live' ? 'e.g. cash; sale of X; new money' : 'e.g. cash sleeve; sale of X; new capital'}
                onChange={(e) => setDecision({ fundingSource: e.target.value })}
                aria-label="Funding source"
              />
            </label>
          </>
        )}
        <label>
          <span className="block text-xs text-muted mb-1">Monitoring owner</span>
          <select className="field-input px-2 py-1.5 text-sm" value={d.owner} onChange={(e) => setDecision({ owner: e.target.value })} aria-label="Monitoring owner">
            <option value="">-</option>
            {portfolio.members.map((m) => <option key={m.name}>{m.name}</option>)}
          </select>
        </label>
        <label>
          <span className="block text-xs text-muted mb-1">Next review</span>
          <input type="date" className="field-input px-2 py-1 text-sm" value={d.nextReview} onChange={(e) => setDecision({ nextReview: e.target.value })} aria-label="Next review date" />
        </label>
      </div>
    </div>
  );
}

function VersionsPanel() {
  const { id, versions, portfolio, user, flush, edit } = useWs();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const me = portfolio.members.find((m) => m.email && m.email.toLowerCase() === user.email.toLowerCase());

  async function saveVersion() {
    setBusy(true);
    setErr(null);
    try {
      if (!(await flush())) throw new Error('Could not save the current edits first.');
      const res = await fetch(`/api/assessments/${id}/versions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setNote('');
      router.refresh();
      location.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function sign(versionId: string, stance: string) {
    const comment = stance === 'agree' ? '' : prompt(`Optional comment (${stance})`) ?? '';
    const res = await fetch(`/api/versions/${versionId}/signoffs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stance, comment }) });
    if (!res.ok) alert((await res.json()).error);
    else location.reload();
  }

  return (
    <div className="mt-6">
      <SectionTitle sub="A saved version freezes the data, price, assumptions, words, portfolio settings and decision as they are now. Later edits never change it. Agreement is recorded against a specific version.">
        Save and review
      </SectionTitle>
      <p className="text-sm mb-4">
        <Link href={`/a/${id}/review`} className="src" onClick={() => void flush()}>Open the review page for the current draft →</Link>
        <span className="text-muted"> Two pages, printable, readable without the modelling screens.</span>
      </p>
      <div className="flex flex-wrap gap-2 items-start no-print">
        <input className="field-input flex-1 min-w-[16rem] px-3 py-2 text-sm" placeholder="Note for this version, e.g. “For discussion 3 Oct”" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Version note" />
        <button onClick={saveVersion} disabled={busy} className="px-4 py-2 rounded bg-ink text-paper text-sm">
          {busy ? 'Saving…' : `Save dated version${edit.decision.choice ? ` (${edit.decision.choice})` : ''}`}
        </button>
      </div>
      {err && <p className="text-sm text-bad mt-2">{err}</p>}
      {!me && <p className="text-xs text-caution mt-2">{user.email} is not listed as a decision-maker in Portfolio settings, so cannot record agreement.</p>}
      <ul className="mt-4 space-y-3">
        {versions.length === 0 && <li className="text-sm text-muted">No versions saved yet.</li>}
        {versions.map((v) => {
          const latest = new Map(v.signoffs.map((s) => [s.member, s]));
          return (
            <li key={v.id} className="border border-rule rounded p-3 bg-card">
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <Link href={`/a/${id}/review?v=${v.version_no}`} className="font-medium text-ink hover:underline">
                  v{v.version_no}
                </Link>
                <span className="text-sm uppercase tracking-wide">{v.decision ?? 'no decision'}</span>
                <span className="text-xs text-muted">
                  {date(v.saved_at)} {new Date(v.saved_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} by {v.saved_by}
                </span>
                {v.note && <span className="text-xs text-ink-2">“{v.note}”</span>}
              </div>
              <div className="flex flex-wrap gap-3 mt-2 text-sm">
                {portfolio.members.map((m) => {
                  const s = latest.get(m.name);
                  return (
                    <span key={m.name} className={cx('px-2 py-0.5 rounded border text-xs', !s ? 'border-rule text-muted' : s.stance === 'agree' ? 'border-good/50 text-good' : s.stance === 'disagree' ? 'border-bad/50 text-bad' : 'border-rule text-ink-2')} title={s ? `${s.stance} · ${new Date(s.recorded_at).toLocaleString('en-GB')}${s.comment ? ` · ${s.comment}` : ''}` : 'No position recorded'}>
                      {m.name}: {s ? s.stance : 'pending'}
                    </span>
                  );
                })}
                {me && v.decision && (
                  <span className="flex gap-1 ml-auto no-print">
                    {(['agree', 'disagree', 'abstain'] as const).map((st) => (
                      <button key={st} onClick={() => sign(v.id, st)} className="text-xs px-2 py-0.5 rounded border border-rule hover:bg-paper">
                        {st === 'agree' ? `Agree as ${me.name}` : st}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SourcesSection() {
  const { ds } = useWs();
  const p = ds.price;
  return (
    <section>
      <SectionTitle id="w-sources">Sources and data caveats</SectionTitle>
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Sources">
          <ul className="text-sm space-y-1.5">
            {ds.sources.map((s) => (
              <li key={s.url}>
                <a className="src" href={s.url} target="_blank" rel="noreferrer">
                  {s.label} ↗
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-4 text-sm border-t border-rule pt-3">
            <p className="font-medium text-ink-2">Price</p>
            <p className="text-ink-2">
              {p.price !== null ? `${perShare(p.price)} ${p.currency}` : 'Unavailable'} · last trade {date(p.asOf, true)} · {p.exchange ?? ''}
            </p>
            <p className="text-xs text-muted mt-1">
              {p.provider}. {p.providerNote} Fetched {date(p.fetchedAt, true)}.
              {p.splits.length ? ` Splits in the last five years: ${p.splits.map((s) => `${s.ratio}-for-1 on ${s.date}`).join(', ')}.` : ' No splits in the last five years.'}
              {p.error ? ` Error: ${p.error}` : ''}
            </p>
          </div>
          <p className="text-xs text-muted mt-3">
            Company data read {date(ds.builtAt, true)}. Route: {ds.route.label} - {ds.route.reason}
          </p>
        </Card>
        <Card title={`All data caveats (${ds.flags.length})`}>
          {ds.flags.length ? <Flags flags={ds.flags} /> : <p className="text-sm text-muted">None.</p>}
        </Card>
      </div>
    </section>
  );
}
