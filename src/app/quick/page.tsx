import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/server/session';
import { QuickAdd } from '@/components/quick/QuickAdd';

// A small window opened by the "＋ Watchlist" bookmark: find the company in what you're reading and add it.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Add to watchlist · Desk' };

export default async function QuickPage({ searchParams }: { searchParams: Promise<{ q?: string; t?: string; u?: string }> }) {
  const user = await currentUser();
  const sp = await searchParams;
  if (!user) redirect('/login');
  return (
    <main className="min-h-screen bg-paper px-5 py-5">
      <QuickAdd selection={(sp.q ?? '').slice(0, 300)} title={(sp.t ?? '').slice(0, 300)} url={(sp.u ?? '').slice(0, 600)} />
    </main>
  );
}
