import { Suspense } from 'react';
import Link from 'next/link';
import { earningsWeek, mondayOf } from '@/lib/server/calendar';
import { companyTable } from '@/lib/server/companies';
import { requireUser } from '@/lib/server/session';
import { getPrefs } from '@/lib/server/prefs';
import { canTransferWatchlists } from '@/lib/server/watchlist-transfer';
import { canFollow, listFollows, syncDueFollows } from '@/lib/server/watchlist-follow';
import { CompaniesTable } from '@/components/dash/CompaniesTable';
import { Heatmap } from '@/components/heatmap/Heatmap';
import { WatchlistsView } from '@/components/dash/WatchlistsView';
import { heatmapData } from '@/lib/server/heatmap';
import { EarningsCalendar, type Ours } from '@/components/dash/EarningsCalendar';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Companies · Desk' };

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export default async function CompaniesPage({ searchParams }: PageProps<'/companies'>) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = sp.tab === 'calendar' ? 'calendar' : sp.tab === 'heatmap' ? 'heatmap' : sp.tab === 'watchlists' ? 'watchlists' : 'companies';
  if (tab === 'heatmap') {
    const heat = await heatmapData();
    return (
      <Shell tab={tab}>
        <Heatmap items={heat.items} asOf={heat.asOf} currency={heat.currency} />
      </Shell>
    );
  }
  // Followed lists catch up first (waiting a few seconds at most).
  const follow = tab === 'watchlists' && canFollow(user);
  if (follow) await syncDueFollows();
  const { rows, watchlists } = await companyTable();
  if (tab === 'watchlists')
    return (
      <Shell tab={tab}>
        <WatchlistsView rows={rows} watchlists={watchlists} prefs={await getPrefs(user.email, 'wl:')} transfer={canTransferWatchlists(user)} follows={follow ? await listFollows() : undefined} />
      </Shell>
    );

  let calendar = null;
  if (tab === 'calendar') {
    // On a weekend, "this week" means the week ahead.
    const now = new Date();
    const weekend = now.getUTCDay() === 0 || now.getUTCDay() === 6;
    const thisWeek = mondayOf(shift(now.toISOString().slice(0, 10), weekend ? 2 : 0));
    const want = typeof sp.week === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? mondayOf(sp.week) : thisWeek;
    const wk = await earningsWeek(want);
    const ours: Ours = {};
    for (const r of rows) ours[r.ticker] = { kinds: r.tags.map((t) => t.kind), labels: [...new Set(r.tags.map((t) => t.label))], watchlists: r.watchlists };
    for (const r of rows) if (!r.tags.length && r.watchlists.length) ours[r.ticker].labels = ['Watchlist'];
    calendar = (
      <EarningsCalendar
        monday={want}
        prev={shift(want, -7)}
        next={shift(want, 7)}
        thisWeek={thisWeek}
        days={wk.days}
        rows={wk.rows}
        ours={ours}
        watchlists={watchlists}
        errors={wk.errors}
      />
    );
  }

  return (
    <Shell tab={tab}>
      {tab === 'calendar' ? (
        calendar
      ) : (
        <Suspense>
          <CompaniesTable rows={rows} watchlists={watchlists} />
        </Suspense>
      )}
    </Shell>
  );
}

const TABS = [
  { id: 'companies', label: 'Companies', href: '/companies' },
  { id: 'watchlists', label: 'Watchlists', href: '/companies?tab=watchlists' },
  { id: 'heatmap', label: 'Heatmap', href: '/companies?tab=heatmap' },
  { id: 'calendar', label: 'Earnings calendar', href: '/companies?tab=calendar' },
];
const BLURB: Record<string, string> = {
  companies: 'Everything held, assessed or watched: live prices, analyst consensus and results dates.',
  watchlists: 'Our watchlists: open one to see its companies, or create a new one.',
  heatmap: 'What we hold at a glance: each box sized by how much we hold, coloured by how it has moved.',
  calendar: 'Who reports when, across the whole US market, with our companies highlighted.',
};

function Shell({ tab, children }: { tab: string; children: React.ReactNode }) {
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-8 space-y-6">
      <header>
        <h1 className="font-serif text-4xl text-ink">Companies</h1>
        <p className="text-ink-2 mt-1">{BLURB[tab]}</p>
      </header>
      <nav className="flex gap-1 border-b border-rule -mt-2 overflow-x-auto" aria-label="Companies views">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            aria-current={tab === t.id ? 'page' : undefined}
            className={`px-3 py-3 text-sm whitespace-nowrap border-b-2 -mb-px ${tab === t.id ? 'border-accent text-ink font-medium' : 'border-transparent text-ink-2 hover:text-ink'}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
