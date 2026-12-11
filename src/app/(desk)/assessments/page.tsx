import Link from 'next/link';
import { listAssessments, listRemovedAssessments } from '@/lib/server/assessments';
import { RemovedAssessments } from '@/components/RemovedAssessments';
import { AnnualReportUpload } from '@/components/AnnualReportUpload';
import { AssessForm } from '@/components/AssessForm';
import { date, displayName } from '@/components/format';

export const dynamic = 'force-dynamic';

const CHOICE: Record<string, string> = { buy: 'Buy', watch: 'Watch', pass: 'Pass' };

export default async function Home({ searchParams }: PageProps<'/assessments'>) {
  const [rows, removed] = await Promise.all([listAssessments(), listRemovedAssessments()]);
  const sp = await searchParams;
  const t = sp.ticker;
  const upload = sp.upload === '1';
  if (upload)
    return (
      <div className="px-4 sm:px-6 xl:px-10 py-12 sm:py-16">
        <AnnualReportUpload open search={typeof sp.q === 'string' ? sp.q.slice(0, 80) : ''} />
      </div>
    );
  const initial = typeof t === 'string' && /^[A-Za-z.\-]{1,10}$/.test(t) ? t.toUpperCase() : '';
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-12 sm:py-16 grid xl:grid-cols-[minmax(0,40rem)_minmax(0,1fr)] gap-x-16 gap-y-12 items-start">
      <div>
      <h1 className="font-serif text-4xl sm:text-5xl text-ink tracking-tight">Assess an investment</h1>
      <p className="text-ink-2 mt-3 mb-8 max-w-xl">
        Enter the US ticker of any company that files with the SEC, including banks, insurers and foreign companies with a US listing (ASML, TSM). The
        assessment is built around seven questions and ends in a recorded Buy, Watch or Pass.
      </p>
      <AssessForm initial={initial} />
      <AnnualReportUpload open={false} />
      </div>

      <section className="xl:pt-3">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2 mb-3">Saved assessments</h2>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">None yet.</p>
        ) : (
          <ul className="divide-y divide-rule border-y border-rule">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/a/${r.id}`} className="flex items-baseline gap-4 py-3 hover:bg-card px-2 -mx-2 rounded">
                  <span className="font-mono text-sm w-16 text-ink">{r.ticker}</span>
                  <span className="flex-1 text-sm text-ink-2 truncate">{displayName(r.company)}</span>
                  <span className="text-xs text-muted hidden sm:inline">
                    {r.versions ? `v${r.versions} saved ${date(r.last_saved)}` : 'draft only'}
                  </span>
                  <span className="text-xs w-20 text-right">
                    {!r.route_supported ? (
                      <span className="text-muted">unsupported</span>
                    ) : r.last_decision ? (
                      <span className="text-ink font-medium">{CHOICE[r.last_decision]}</span>
                    ) : (
                      <span className="text-muted">in progress</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <RemovedAssessments rows={removed} />
      </section>
    </div>
  );
}
