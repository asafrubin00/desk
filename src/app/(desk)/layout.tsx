import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signOut } from '@/auth';
import { Mark } from '@/components/Mark';
import { MobileMenu, NavLinks } from '@/components/NavLinks';
import { currentUser } from '@/lib/server/session';
import { BackForward, NavMemory } from '@/components/nav/NavMemory';
import { AskPanel } from '@/components/ask/AskPanel';
import { OverlayHost } from '@/components/ui/Overlay';
import { demoMode, ensureDemoSeed } from '@/lib/server/demo';
import { DeskSwitch, type OtherDesk } from '@/components/nav/DeskSwitch';
import { getPrefs } from '@/lib/server/prefs';
import { canTransferWatchlists } from '@/lib/server/watchlist-transfer';

export default async function DeskLayout({ children }: LayoutProps<'/'>) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const demo = demoMode();
  if (demo) await ensureDemoSeed();
  const account = demo ? (
      <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent whitespace-nowrap">Demo</span>
    ) : user.name !== 'Local development' ? (
      <form action={async () => { 'use server'; await signOut({ redirectTo: '/login' }); }}>
        <button className="hover:text-ink underline-offset-2 hover:underline">Sign out</button>
      </form>
    ) : (
      <span className="px-1.5 py-0.5 rounded bg-caution-bg text-caution whitespace-nowrap" title="DEV_AUTH_BYPASS is on; only honoured on localhost in development">dev sign-in</span>
    );
  // The other-Desk button: never in the demo; otherwise for those allowed to transfer watchlists.
  const switcher = !demo && canTransferWatchlists(user) ? ((await getPrefs(user.email, 'desk:other'))['desk:other'] as OtherDesk | null | undefined) ?? null : undefined;
  return (
    <>
      <header className="brand-bar no-print border-b border-rule sticky top-0 z-30">
        <div className="px-4 sm:px-6 xl:px-10 h-14 flex items-center gap-2 sm:gap-5">
          <Link href={demo ? '/portfolio' : '/'} className="flex items-center gap-2.5 text-accent">
            <Mark className="w-8 h-8" />
            <span className="hidden sm:inline font-serif text-[22px] font-medium tracking-[0.01em] text-ink whitespace-nowrap">Desk</span>
          </Link>
          {switcher !== undefined && <DeskSwitch initial={switcher} />}
          <BackForward />
          <NavLinks demo={demo} />
          <div className="hidden xl:flex ml-auto items-center gap-3 text-xs text-muted shrink-0">
            {!demo && <a href="/widget" className="hover:text-ink">Phone widget</a>}
            {!demo && <a href="/security" className="hover:text-ink">Security</a>}
            {!demo && <span className="hidden 2xl:inline">{user.email}</span>}
            {account}
          </div>
          <MobileMenu email={user.email} account={account} demo={demo} />
        </div>
      </header>
      {demo && (
        <div className="no-print border-b border-rule bg-accent-soft/60 px-4 sm:px-6 xl:px-10 py-2 text-xs text-ink-2 flex flex-wrap gap-x-4 gap-y-1">
          <span>
            <b className="text-ink font-medium">You’re looking at a demo.</b> The portfolio is made up; prices and company data are real. Change anything you like: your edits are yours alone and vanish after a day.
          </span>
          <span className="text-muted">Your own Desk, linked to your own broker: coming soon.</span>
        </div>
      )}
      <NavMemory />
      <main className="flex-1">{children}</main>
      <AskPanel />
      <OverlayHost />
      <footer className="no-print border-t border-rule px-4 py-3 text-center text-xs text-muted">
        Desk · built by Asaf Rubin · not investment advice
      </footer>
    </>
  );
}
