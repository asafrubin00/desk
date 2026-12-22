import { bookAttention } from '@/lib/books/attention';
import { syncAlerts } from '@/lib/server/alerts';
import { bookDashboard } from '@/lib/server/books';
import { demoMode } from '@/lib/server/demo';
import { requireUser } from '@/lib/server/session';
import { syncIfStale, t212Configured } from '@/lib/server/t212';
import { Attention, AlertsHeading } from '@/components/dash/Attention';
import { SectionNav } from '@/components/dash/SectionNav';
import { day, Explain, money, Move, Panel, pct0, pctS, Stat, TargetBar } from '@/components/dash/bits';
import { EarningsList } from '@/components/dash/EarningsList';
import { Holdings } from '@/components/dash/HoldingsTable';
import { MoneyRecord } from '@/components/dash/MoneyRecord';
import { PerformanceChart } from '@/components/dash/PerformanceChart';
import { RefreshedAt } from '@/components/dash/RefreshedAt';
import { RulesEditor } from '@/components/dash/RulesEditor';
import { SyncButton } from '@/components/dash/SyncButton';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Portfolio · Desk' };

const thisYear = (iso: string) => iso.slice(0, 4) === new Date().toISOString().slice(0, 4);

export default async function PortfolioPage() {
  await requireUser();
  const demo = demoMode();
  if (!demo) await syncIfStale();
  const d = await bookDashboard();
  const s = d.summary;
  const m = (n: number | null | undefined, dp = 0) => money(n, d.currency, dp);
  const attention = bookAttention(d);
  await syncAlerts('main', attention);
  const start = d.perf.find((p) => p.id === 'start');
  const invested = d.holdings.reduce((a, h) => a + (h.value ?? 0), 0);
  const earnings = d.holdings
    .filter((h) => h.earnings)
    .map((h) => ({ ticker: h.ticker, name: h.name, date: h.earnings!.date, confirmed: h.earnings!.confirmed, time: h.earnings!.time, where: h.bucket === 'core' ? 'Core' : 'Opportunistic', watch: h.watch, plan: h.plan }));
  const R = d.rules;
  const funds = d.holdings.filter((h) => !h.reports).map((h) => h.ticker);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-4xl text-ink">Portfolio</h1>
          <p className="text-ink-2 mt-1">
            {demo
              ? 'A made-up practice portfolio, so you can see how the Desk works. Prices are real and update by themselves.'
              : 'My Trading 212 account. Trades, dividends and cash sync from Trading 212; prices update by themselves.'}{' '}
            Figures in {d.currency}.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <RefreshedAt at={d.asOf} />
          {!demo && t212Configured() && <SyncButton last={d.sync.lastOk} error={d.sync.error} />}
        </div>
      </header>

      <SectionNav
        items={[
          { id: 'alerts', label: 'Alerts' },
          { id: 'portfolio-view', label: 'Portfolio view' },
          { id: 'holdings', label: 'Holdings' },
          { id: 'results', label: 'Upcoming results' },
          { id: 'transactions', label: 'Transactions' },
        ]}
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 gap-4">
        <Stat label="Market value" value={m(s.value)} sub={<span className="text-muted">{m(invested)} invested</span>} />
        <Stat
          label={`Total gain on ${m(s.netContributed)} put in`}
          value={<Move v={s.totalGain}>{m(s.totalGain)}</Move>}
          sub={<Move v={s.totalGainPct}>{pctS(s.totalGainPct)} net of costs</Move>}
        />
        <Stat label="Today" value={<Move v={s.dayChange}>{m(s.dayChange)}</Move>} sub={<Move v={s.dayChange}>{pctS(s.value - s.dayChange > 0 ? s.dayChange / (s.value - s.dayChange) : null, 2)}</Move>} hint="Change since the previous close" />
        {start ? (
          <Stat
            label={`Since first trade (${day(start.from, { year: !thisYear(start.from) })})`}
            value={<Move v={start.portfolio}>{pctS(start.portfolio)}</Move>}
            sub={<span className="text-muted">S&amp;P 500 <Move v={start.sp500}>{pctS(start.sp500)}</Move></span>}
            hint="Time-weighted return, net of costs"
          />
        ) : (
          <Stat label="Since first trade" value="-" sub={<span className="text-muted">No trades yet</span>} />
        )}
        <Stat label="Cash" value={m(s.cash)} sub={<span className="text-muted">{pct0(d.cashShare)} of the portfolio</span>} />
      </div>

      <section id="alerts" className="scroll-mt-40">
        <AlertsHeading />
        <Attention items={attention} />
      </section>

      <div id="portfolio-view" className="grid xl:grid-cols-3 gap-6 scroll-mt-40">
        <Panel title="Benchmark: S&P 500" className="xl:col-span-2">
          {d.chart.length > 1 && d.startDate ? (
            <PerformanceChart chart={d.chart} startDate={d.startDate} startLabel={`Since ${day(d.startDate, { year: !thisYear(d.startDate) })}`} />
          ) : (
            <p className="text-sm text-muted py-10 text-center">The chart starts after the first trade.</p>
          )}
          <Explain>
            Time-weighted return, net of all costs; money put in or taken out doesn’t count as gain or loss. The S&amp;P 500 is price return, converted to {d.currency} at the
            European Central Bank’s daily rates so the comparison is like for like.
          </Explain>
        </Panel>

        <Panel title="Allocation">
          <div className="space-y-5">
            {d.buckets.map((b) => (
              <div key={b.id}>
                <div className="flex justify-between text-sm mb-1.5">
                  <span className="text-ink font-medium">{b.label}</span>
                  <span className="num">
                    {pct0(b.share)} {b.target > 0 && <span className="text-muted">/ target {pct0(b.target)}</span>}
                  </span>
                </div>
                <TargetBar value={b.share} target={b.target} max={1} />
              </div>
            ))}
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-ink font-medium">Cash {m(s.cash)}</span>
                <span className="num">
                  {pct0(d.cashShare)} <span className="text-muted">/ floor {pct0(R.cashFloor, 0)}</span>
                </span>
              </div>
              <TargetBar value={d.cashShare} target={R.cashFloor} max={0.3} />
            </div>
            <div className="border-t border-rule pt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-xs text-muted">Income (dividends + interest)</div>
                <div className="num text-good">{m(s.dividends + s.interest, 2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">Costs paid</div>
                <div className="num">{m(s.tradingFees + s.accountFees, 2)}</div>
                <div className="text-[11px] text-muted">FX and stamp duty {m(s.tradingFees, 2)} · other {m(s.accountFees, 2)}</div>
              </div>
            </div>
          </div>
        </Panel>
      </div>

      <Panel id="holdings" className="scroll-mt-40!" title={`Holdings (${d.holdings.length})`} aside="Select a row for the thesis, sell trigger and key data">
        {d.holdings.length ? (
          <Holdings holdings={d.holdings} total={invested} currency={d.currency} />
        ) : (
          <p className="text-sm text-muted">Nothing held yet.</p>
        )}
        {s.missingPrices.length > 0 && <p className="text-sm text-caution mt-3">No price for {s.missingPrices.join(', ')}; left out of the totals.</p>}
      </Panel>

      <div className="grid xl:grid-cols-3 gap-6">
        <Panel id="results" title="Upcoming results" className="xl:col-span-2 scroll-mt-40!" aside="Estimated dates may shift by a day or two.">
          <EarningsList items={earnings} />
          <p className="text-xs text-muted mt-3">
            {funds.length ? `Funds (${funds.join(', ')}) don’t report. ` : ''}Dates and consensus: Nasdaq.com, US listings only.
          </p>
        </Panel>
        <Panel title="Portfolio rules">
          <RulesEditor rules={R} currency={d.currency} />
        </Panel>
      </div>

      <Panel
        id="transactions"
        className="scroll-mt-40!"
        title="Transactions"
        aside={demo ? 'Made-up trades for the demo' : d.syncedAt ? `Synced from Trading 212, ${day(d.syncedAt, { year: true })}` : 'Not synced yet'}
      >
        <MoneyRecord
          entries={d.entries}
          accounts={['T212']}
          currency={d.currency}
          tickers={d.holdings.map((h) => ({ ticker: h.ticker, name: h.name, account: 'T212' }))}
        />
      </Panel>

      {d.dataProblems.length > 0 && (
        <details className="text-xs text-muted">
          <summary>Data notes</summary>
          <ul className="mt-2 space-y-1">
            {d.dataProblems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-muted">
        Prices: Nasdaq, CNBC and Yahoo Finance, about 15 minutes delayed. Holdings priced in other currencies are converted at the European Central Bank’s reference rates.
      </p>
    </div>
  );
}
