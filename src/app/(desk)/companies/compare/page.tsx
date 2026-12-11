import Link from 'next/link';
import { requireUser } from '@/lib/server/session';
import { compareData, MAX_COMPARE } from '@/lib/server/compare';
import { CompareView } from '@/components/compare/CompareView';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Compare · Desk' };

export default async function ComparePage({ searchParams }: PageProps<'/companies/compare'>) {
  await requireUser();
  const sp = await searchParams;
  const raw = typeof sp.t === 'string' ? sp.t : '';
  const tickers = [...new Set(raw.split(',').map((t) => t.trim().toUpperCase()).filter((t) => /^[A-Z0-9.\-^]{1,14}$/.test(t)))].slice(0, MAX_COMPARE);
  const companies = tickers.length ? await compareData(tickers) : [];
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-6 space-y-5">
      <header>
        <p className="text-xs text-muted">
          <Link href="/companies" className="text-link">Companies</Link> / Compare
        </p>
        <h1 className="font-serif text-4xl text-ink mt-1">Compare</h1>
        <p className="text-ink-2 mt-1">Up to {MAX_COMPARE} companies side by side. Tick them on the Companies page, or add them here.</p>
      </header>
      <CompareView companies={companies} />
    </div>
  );
}
