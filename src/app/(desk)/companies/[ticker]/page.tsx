import Link from 'next/link';
import { notFound } from 'next/navigation';
import { companyProfile } from '@/lib/server/profile';
import { requireUser } from '@/lib/server/session';
import { SectionNav } from '@/components/dash/SectionNav';
import { Pill } from '@/components/dash/bits';
import { PriceChart } from '@/components/company/PriceChart';
import { Financials } from '@/components/company/Financials';
import { StatementChart } from '@/components/company/StatementChart';
import { AboutText } from '@/components/company/About';
import { WatchlistButton } from '@/components/company/WatchlistButton';
import { Checklist, FairValueBar } from '@/components/company/Snapshot';
import { SpiderSummary } from '@/components/company/SpiderSummary';
import { Rail } from '@/components/company/Rail';
import { InsidersPanel, LeadershipPanel, OwnershipPanel } from '@/components/company/People';
import { ResultsPlanPanel } from '@/components/company/ResultsPlan';
import { AskButton } from '@/components/ask/AskButton';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/companies/[ticker]'>) {
  const { ticker } = await params;
  return { title: `${decodeURIComponent(ticker).toUpperCase()} · Desk` };
}

const money = (n: number | null | undefined, ccy = 'USD', dp = 2) =>
  n === null || n === undefined ? '-' : `${ccy === 'USD' ? '$' : ccy === 'GBP' ? '£' : `${ccy} `}${n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
const pct = (n: number | null | undefined, dp = 1, signed = false) =>
  n === null || n === undefined ? '-' : `${signed && n >= 0 ? '+' : ''}${(n * 100).toFixed(dp)}%`;
const date = (iso: string, withYear = false) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: withYear ? undefined : 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const daysTo = (iso: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export default async function CompanyPage({ params }: PageProps<'/companies/[ticker]'>) {
  await requireUser();
  const { ticker } = await params;
  const raw = decodeURIComponent(ticker);
  if (!/^[A-Za-z0-9.\-^]{1,14}$/.test(raw)) notFound();
  const p = await companyProfile(raw);
  const pos = p.position;
  const q = p.quote;
  const up = (q.change ?? 0) >= 0;

  const assessHref = pos.assessment ? `/a/${pos.assessment.id}` : `/assessments?ticker=${encodeURIComponent(p.ticker)}`;
  const soon = pos.nextResults && daysTo(pos.nextResults.date) >= 0 && daysTo(pos.nextResults.date) <= 21 ? pos.nextResults : null;
  const resultsLabel = soon ? `${date(soon.date)}${daysTo(soon.date) === 0 ? ' (today)' : daysTo(soon.date) === 1 ? ' (tomorrow)' : ` (in ${daysTo(soon.date)} days)`}` : null;
  const ax = (k: string) => p.insight?.axes.find((a) => a.key === k) ?? null;
  const hasFigures = !!p.insight;
  const items: { id: string; label: string; n: number | null }[] = [];
  let n = 0;
  const add = (id: string, label: string, numbered = true) => items.push({ id, label, n: numbered ? ++n : null });
  if (soon) add('plan', 'Results plan', false);
  add('overview', 'Overview');
  if (hasFigures) {
    add('valuation', 'Valuation');
    add('future', 'Future growth');
    add('past', 'Past performance');
    add('health', 'Financial health');
    add('dividends', 'Dividends');
  } else if (p.analyst) add('valuation', 'Analysts');
  if (p.usListed) {
    add('management', 'Management');
    add('ownership', 'Ownership');
  }
  if (!soon) add('plan', 'Results plan');
  if (p.filings.length || p.news.length) add('news', 'News & filings');
  const num = (id: string) => items.find((i) => i.id === id)?.n ?? null;
  const priceText = money(q.price, q.currency);
  const changeText = q.change !== null ? `${up ? '+' : ''}${q.change.toFixed(2)} (${pct(q.changePct, 2, true)})` : null;
  const statsByLabel = (re: RegExp) => p.stats.filter((s) => re.test(s.label));

  const analystsCard = p.analyst ? (
    <Card title="Analysts">
      {(() => {
              const a = p.analyst!;
              const n = (a.buy ?? 0) + (a.hold ?? 0) + (a.sell ?? 0);
              const upside = a.upside ?? (a.target && q.price && q.currency === 'USD' ? a.target / q.price - 1 : null);
              return (
                <>
                  <p className="flex items-baseline gap-3">
                    <span className="font-serif text-3xl text-ink">{a.consensus ?? '-'}</span>
                    {n > 0 && <span className="text-sm text-muted">{n} analysts</span>}
                  </p>
                  {n > 0 && (
                    <>
                      <div className="flex h-2 rounded overflow-hidden mt-3" aria-hidden>
                        <div style={{ width: `${((a.buy ?? 0) / n) * 100}%` }} className="bg-good/70" />
                        <div style={{ width: `${((a.hold ?? 0) / n) * 100}%` }} className="bg-caution/60" />
                        <div style={{ width: `${((a.sell ?? 0) / n) * 100}%` }} className="bg-bad/70" />
                      </div>
                      <p className="text-xs text-muted mt-1 num">{a.buy ?? 0} buy · {a.hold ?? 0} hold · {a.sell ?? 0} sell</p>
                    </>
                  )}
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm num mt-4">
                    <dt className="text-muted">12-month target (average)</dt>
                    <dd className="text-right">
                      {money(a.target)} {upside !== null && <span className={upside >= 0 ? 'text-good' : 'text-bad'}>{pct(upside, 0, true)}</span>}
                    </dd>
                    {a.targetLow && a.targetHigh && (
                      <>
                        <dt className="text-muted">Target range</dt>
                        <dd className="text-right">{money(a.targetLow, 'USD', 0)} to {money(a.targetHigh, 'USD', 0)}</dd>
                      </>
                    )}
                  </dl>
                  <p className="text-xs text-muted mt-3">
                    {a.source === 'TradingView' ? (
                      <>Consensus from TradingView; targets converted to US dollars.</>
                    ) : (
                      <>
                        Consensus from Nasdaq.com.{' '}
                        <a className="text-link" href={`https://www.nasdaq.com/market-activity/stocks/${encodeURIComponent(p.ticker.toLowerCase())}/analyst-research`} target="_blank" rel="noreferrer">Detail ↗</a>
                      </>
                    )}
                  </p>
                </>
              );
            })()}
    </Card>
  ) : null;

  const planSection = (
    <Section id="plan" n={num('plan')} title="Results plan" summary={soon && resultsLabel ? `Reports ${resultsLabel}` : 'What we look for when it reports, and what we’ll do'}>
      <Card>
        <ResultsPlanPanel ticker={p.ticker} initial={p.plan} nextResults={soon && resultsLabel ? { date: soon.date, label: resultsLabel } : null} />
      </Card>
    </Section>
  );

  return (
    <div className="px-4 sm:px-6 xl:px-10 py-6">
      <div className="xl:grid xl:grid-cols-[15rem_minmax(0,1fr)] xl:gap-10">
        <Rail items={items} axes={p.insight?.axes ?? null} name={p.name} ticker={p.ticker} price={priceText} change={changeText} up={up} />

        <div className="min-w-0 space-y-10">
          <header>
            <p className="text-xs text-muted">
              <Link href="/companies" className="text-link">Companies</Link> / {p.name}
            </p>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2 mt-1">
              <div className="min-w-0">
                <h1 className="font-serif text-4xl sm:text-5xl text-ink leading-tight">
                  {p.name} <span className="font-sans text-base text-muted align-middle">{p.ticker}</span>
                </h1>
                {p.tagline && <p className="text-sm text-ink-2 mt-1">{p.tagline}</p>}
              </div>
              <div className="sm:ml-auto sm:text-right">
                <p>
                  <span className="font-serif text-4xl text-ink">{priceText}</span>{' '}
                  {changeText && <span className={`num text-sm ml-1 ${up ? 'text-good' : 'text-bad'}`}>{changeText}</span>}
                </p>
                <p className="text-xs text-muted">
                  {q.asOf ? `${new Date(q.asOf).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })} UK time · ` : ''}
                  {q.source}, about 15 minutes delayed{q.note ? ` · ${q.note}` : ''} ·{' '}
                  <a href={p.yahooUrl} target="_blank" rel="noreferrer" className="text-link">Yahoo Finance ↗</a>
                </p>
                <div className="mt-3 flex flex-wrap gap-2 sm:justify-end">
                  <AskButton label="Catch me up" ticker={p.ticker} prompt={`Catch me up on ${p.name} (${p.ticker}).`} brief />
                  <WatchlistButton ticker={p.ticker} initial={pos.lists} />
                </div>
              </div>
            </div>
            <div className="xl:hidden mt-4">
              <SectionNav top="top-14" items={items.map((i) => ({ id: i.id, label: i.n ? `${i.n} ${i.label}` : i.label }))} />
            </div>
          </header>

          {p.datasetError && p.basis === 'market-only' && (
            <p className="text-sm text-caution bg-caution-bg rounded px-3 py-2">
              {p.datasetError}{' '}
              {p.related ? (
                <>
                  Its figures are on the page for <Link href={`/companies/${encodeURIComponent(p.related.ticker)}`} className="underline">{p.related.label}</Link>.
                </>
              ) : (
                <>
                  To see its figures, Spidergram and fair value here, <Link href={`/assessments?upload=1&q=${encodeURIComponent(p.name)}`} className="underline">import its annual report</Link> (the Desk can find it for you).
                </>
              )}
            </p>
          )}

          {soon && planSection}

          <Section id="overview" n={num('overview')} title="Overview" summary={p.insight ? `${p.insight.axes.reduce((a, x) => a + x.score, 0)} of 30 checks passed` : undefined}>
            <div className="grid lg:grid-cols-3 gap-4">
              <Card className="lg:col-span-2">
                {p.basis === 'annual-report' ? (
                  <p className="text-sm text-ink-2">Figures on this page come from the uploaded annual report, so the company has no SEC filings to summarise.</p>
                ) : (
                  <AboutText ticker={p.ticker} initial={p.about} canWrite={p.canWriteAbout} fallback={p.description} />
                )}
                <dl className="grid sm:grid-cols-2 gap-x-8 mt-4 text-sm">
                  {p.facts.map((f) => (
                    <div key={f.label} className="flex justify-between gap-3 border-b border-dashed border-rule-strong py-1.5">
                      <dt className="text-muted">{f.label}</dt>
                      <dd className="text-right text-ink">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
              <Card title={<span className="text-accent">Position</span>} className="border-accent-soft!">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {pos.held ? (
              <>
                <dt className="text-muted"><Link href="/portfolio#holdings" className="hover:underline underline-offset-4">Portfolio</Link></dt>
                <dd className="text-right">{pos.held.bucket}</dd>
                <dt className="text-muted">Shares · cost incl. costs</dt>
                <dd className="text-right num">{pos.held.qty.toLocaleString('en-US')} · {money(pos.held.cost, pos.held.currency, 0)}</dd>
                <dt className="text-muted">Value now</dt>
                <dd className="text-right num">
                  {money(pos.held.value, pos.held.currency, 0)} <span className={(pos.held.gainPct ?? 0) >= 0 ? 'text-good' : 'text-bad'}>{pct(pos.held.gainPct, 1, true)}</span>
                </dd>
                {pos.held.target > 0 && (
                  <>
                    <dt className="text-muted">Weight / target</dt>
                    <dd className="text-right num">{pct(pos.held.weight)} / {pct(pos.held.target)}</dd>
                  </>
                )}
              </>
            ) : (
              <>
                <dt className="text-muted"><Link href="/portfolio" className="hover:underline underline-offset-4">Portfolio</Link></dt>
                <dd className="text-right text-muted">not held</dd>
              </>
            )}
            <dt className="text-muted"><Link href="/portfolio/playground" className="hover:underline underline-offset-4">The plan</Link></dt>
            <dd className="text-right">{pos.plan ? `${money(pos.plan.value, pos.plan.currency, 0)} (${pos.plan.sleeve})` : <span className="text-muted">not in it</span>}</dd>
            <dt className="text-muted">Assessment</dt>
            <dd className="text-right">
              {pos.assessment ? (
                <Link href={`/a/${pos.assessment.id}`} className="text-link">{pos.assessment.status} →</Link>
              ) : (
                <Link href={`/assessments?ticker=${encodeURIComponent(p.ticker)}`} className="text-link">Start assessment →</Link>
              )}
            </dd>
            <dt className="text-muted">Next results</dt>
            <dd className="text-right">
              {pos.nextResults ? (
                <>
                  {date(pos.nextResults.date)}{pos.nextResults.time ? `, ${pos.nextResults.time}` : ''}{' '}
                  <Pill>{pos.nextResults.confirmed ? `in ${daysTo(pos.nextResults.date)} days` : 'estimated'}</Pill>
                </>
              ) : (
                <span className="text-muted">not announced</span>
              )}
            </dd>
          </dl>
          {pos.held && (pos.held.why || pos.held.watch || pos.held.trigger) && (
            <div className="mt-4 text-sm text-ink-2 space-y-1">
              {pos.held.why && <p><b className="text-ink font-medium">Why I own it.</b> {pos.held.why}</p>}
              {pos.held.trigger && <p><b className="text-ink font-medium">Sell trigger.</b> {pos.held.trigger}</p>}
              {pos.held.watch && <p><b className="text-ink font-medium">Watch at results.</b> {pos.held.watch}</p>}
            </div>
          )}
          {(pos.note || pos.watchlists.length > 0) && (
            <div className="mt-4 text-sm text-ink-2 space-y-1">
              {pos.note && <p className="whitespace-pre-wrap"><b className="text-ink font-medium">Note.</b> {pos.note}</p>}
              {pos.watchlists.length > 0 && <p className="text-xs text-muted">Watchlists: <Link href="/companies?tab=watchlists" className="text-link">{pos.watchlists.join(' · ')}</Link></p>}
            </div>
          )}
          {!pos.inCompanies && <p className="mt-4 text-xs text-muted">Not on the Companies list yet. Adding it to a watchlist puts it there, where you can keep notes and follow its results.</p>}
              </Card>
              <Card title="Price" className={p.insight ? 'lg:col-span-2' : 'lg:col-span-3'}>
                <PriceChart points={p.history} currency={p.historyCurrency} />
              </Card>
              {p.insight && (
                <Card title="Spidergram">
                  <SpiderSummary axes={p.insight.axes} />
                </Card>
              )}
            </div>
          </Section>

          {hasFigures ? (
            <>
              <Section id="valuation" n={num('valuation')} title="Valuation" summary={p.insight!.fair ? ({ 'about right': 'About right on our cash flow model', undervalued: 'Undervalued on our cash flow model', overvalued: 'Overvalued on our cash flow model', disagree: 'Our model and the market disagree', nofit: "Our model doesn't fit this company" } as const)[p.insight!.fair.verdict] : undefined}>
                <div className="grid lg:grid-cols-2 2xl:grid-cols-3 gap-4">
                  <Card title="Share price vs fair value">
                    <FairValueBar fair={p.insight!.fair} note={p.insight!.fairNote} assessmentHref={assessHref} />
                  </Card>
                  <Card title="Value checks">
                    <Checklist axis={ax('value')!} />
                  </Card>
                  <Card title="Key numbers" className="lg:col-span-2 2xl:col-span-1">
                    <Stats rows={p.stats} cols={1} />
                    {p.statsNote && <p className="text-xs text-muted mt-3">{p.statsNote}</p>}
                  </Card>
                </div>
              </Section>

              <Section id="future" n={num('future')} title="Future growth">
                <div className="grid lg:grid-cols-2 gap-4">
                  <Card title="Growth checks">
                    <Checklist axis={ax('future')!} />
                  </Card>
                  {analystsCard ?? (
                    <Card title="Analysts">
                      <p className="text-sm text-muted">No analyst estimates for this listing.</p>
                    </Card>
                  )}
                </div>
              </Section>

              <Section id="past" n={num('past')} title="Past performance">
                <div className="grid lg:grid-cols-3 gap-4">
                  <Card title="Results by year and quarter" className="lg:col-span-2">
                    {p.statementChart ? <StatementChart data={p.statementChart} /> : <p className="text-sm text-muted">No statement history.</p>}
                  </Card>
                  <Card title="Track-record checks">
                    <Checklist axis={ax('past')!} />
                  </Card>
                  {p.annual.length > 0 && (
                    <Card title="Key figures" className="lg:col-span-3">
                      <Financials annual={p.annual} quarters={p.quarters} ttm={p.ttm} balance={null} source={p.financialsSource} />
                    </Card>
                  )}
                </div>
              </Section>

              <Section id="health" n={num('health')} title="Financial health">
                <div className="grid lg:grid-cols-2 gap-4">
                  <Card title="Balance-sheet checks">
                    <Checklist axis={ax('health')!} />
                  </Card>
                  {p.balance && (
                    <Card title={`Balance sheet${p.balance.asOf ? `, ${date(p.balance.asOf, true)}` : ''}`}>
                      <Balance lines={p.balance.lines} />
                    </Card>
                  )}
                </div>
              </Section>

              <Section id="dividends" n={num('dividends')} title="Dividends">
                <div className="grid lg:grid-cols-2 gap-4">
                  <Card title="Dividend checks">
                    <Checklist axis={ax('dividends')!} />
                  </Card>
                  <Card title="Dividend numbers">
                    <Stats rows={statsByLabel(/dividend|yield|payout|buyback/i)} empty="No dividend figures." />
                  </Card>
                </div>
              </Section>
            </>
          ) : (
            analystsCard && (
              <Section id="valuation" n={num('valuation')} title="Analysts">
                <div className="grid lg:grid-cols-2 gap-4">{analystsCard}</div>
              </Section>
            )
          )}

          {p.usListed && (
            <>
              <Section id="management" n={num('management')} title="Management">
                <Card>
                  <LeadershipPanel ticker={p.ticker} />
                </Card>
              </Section>
              <Section id="ownership" n={num('ownership')} title="Ownership">
                <div className="grid xl:grid-cols-2 gap-4">
                  <Card title="Who owns it">
                    <OwnershipPanel ticker={p.ticker} />
                  </Card>
                  <Card title="Insider trading">
                    <InsidersPanel ticker={p.ticker} />
                  </Card>
                </div>
              </Section>
            </>
          )}

          {!soon && planSection}

          {(p.filings.length > 0 || p.news.length > 0) && (
            <Section id="news" n={num('news')} title="News & filings" summary={p.secUrl ? undefined : undefined}>
              <Card aside={p.secUrl ? <a href={p.secUrl} target="_blank" rel="noreferrer" className="text-link">All SEC filings ↗</a> : null}>
                <div className="grid md:grid-cols-2 gap-6 text-sm">
              {p.filings.length > 0 && (
                <div>
                  <h3 className="text-xs text-muted mb-2">From the company (SEC filings)</h3>
                  <ul className="space-y-2">
                    {p.filings.map((f) => (
                      <li key={f.url} className="flex gap-3">
                        <span className="text-muted num w-14 shrink-0">{date(f.date).replace(/^\w+ /, '')}</span>
                        <a href={f.url} target="_blank" rel="noreferrer" className={`hover:underline ${/^Results|Annual|Quarterly/.test(f.label) ? 'text-ink font-medium' : 'text-ink-2'}`}>
                          {f.label} <span className="text-muted text-xs">{f.form} ↗</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {p.news.length > 0 && (
                <div>
                  <h3 className="text-xs text-muted mb-2">Headlines (Nasdaq.com)</h3>
                  <ul className="space-y-2">
                    {p.news.map((n) => (
                      <li key={n.url} className="flex gap-3">
                        <span className="text-muted num w-14 shrink-0">{n.date ? date(n.date).replace(/^\w+ /, '') : ''}</span>
                        <a href={n.url} target="_blank" rel="noreferrer" className="text-ink-2 hover:underline">
                          {n.title} {n.source && <span className="text-muted text-xs">{n.source}</span>}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
              </Card>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ id, n, title, summary, children }: { id: string; n: number | null; title: string; summary?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3 pb-2 border-b border-rule">
        {n !== null && <span className="font-serif text-2xl text-muted num">{n}</span>}
        <h2 className="font-serif text-2xl sm:text-3xl text-ink">{title}</h2>
        {summary && <span className="text-sm text-ink-2 sm:ml-auto">{summary}</span>}
      </div>
      {children}
    </section>
  );
}

function Card({ title, aside, className = '', children }: { title?: React.ReactNode; aside?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={`bg-card border border-rule rounded-lg p-5 min-w-0 ${className}`}>
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-3 mb-3">
          {title && <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-2">{title}</h3>}
          {aside && <div className="text-xs text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

function Stats({ rows, empty = 'No figures.', cols = 2 }: { rows: { label: string; value: string }[]; empty?: string; cols?: 1 | 2 }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <dl className={`grid gap-x-6 text-sm num ${cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-1'}`}>
      {rows.map((s) => (
        <div key={s.label} className="flex justify-between gap-3 border-b border-dashed border-rule-strong py-1.5">
          <dt className="text-muted">{s.label}</dt>
          <dd className="text-right text-ink whitespace-nowrap">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Balance({ lines }: { lines: { label: string; value: number | null }[] }) {
  const f = (v: number | null) => (v === null ? '-' : `$${(v / 1e9).toFixed(Math.abs(v) >= 1e10 ? 0 : 1)}bn`);
  return (
    <dl className="grid sm:grid-cols-2 gap-x-6 text-sm num">
      {lines.map((l) => (
        <div key={l.label} className="flex justify-between gap-3 border-b border-dashed border-rule-strong py-1.5">
          <dt className="text-muted">{l.label}</dt>
          <dd className="text-right text-ink">{f(l.value)}</dd>
        </div>
      ))}
    </dl>
  );
}
