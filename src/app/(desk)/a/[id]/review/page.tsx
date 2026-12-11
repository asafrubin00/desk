import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Review } from '@/components/Review';
import { PrintButton } from '@/components/PrintButton';
import { getAssessment, getPortfolio, getVersion, recordedDecision } from '@/lib/server/assessments';
import { requireUser } from '@/lib/server/session';
import { fitContext } from '@/lib/server/books';
import { bookOf } from '@/lib/assessment';

export const dynamic = 'force-dynamic';

export default async function ReviewPage({ params, searchParams }: PageProps<'/a/[id]/review'>) {
  await requireUser();
  const { id } = await params;
  const { v } = await searchParams;
  const a = await getAssessment(id);
  if (!a) notFound();
  const portfolioNow = await getPortfolio();

  if (v) {
    const version = await getVersion(id, Number(v));
    if (!version) notFound();
    const rec = await recordedDecision(a.versions.filter((x) => x.version_no === version.version_no), version.snapshot.portfolio.members);
    return (
      <>
        <Toolbar id={id} label={`Saved version ${version.version_no} - frozen; later edits do not change it.`} versions={a.versions.map((x) => x.version_no)} />
        <Review
          draft={version.snapshot.draft}
          portfolio={version.snapshot.portfolio}
          live={version.snapshot.live ?? null}
          version={version}
          recordedLabel={rec ? `Recorded decision - agreed by ${rec.agreedBy.join(', ')}` : `Saved status: ${version.snapshot.status}. Not agreed by all decision-makers.`}
        />
      </>
    );
  }
  return (
    <>
      <Toolbar id={id} label="Working draft - reflects the latest edits." versions={a.versions.map((x) => x.version_no)} />
      <Review draft={a.row.draft} portfolio={portfolioNow} live={bookOf(a.row.draft.fit) === 'live' ? await fitContext() : null} version={null} />
    </>
  );
}

function Toolbar({ id, label, versions }: { id: string; label: string; versions: number[] }) {
  return (
    <div className="no-print max-w-[820px] mx-auto px-4 sm:px-0 pt-6 flex flex-wrap items-center gap-3 text-sm">
      <Link href={`/a/${id}`} className="text-link">← Back to assessment</Link>
      <span className="text-muted">{label}</span>
      <span className="ml-auto flex items-center gap-2">
        {versions.length > 0 && (
          <span className="text-xs text-muted">
            Versions:{' '}
            <Link className="src" href={`/a/${id}/review`}>draft</Link>
            {versions.map((n) => (
              <span key={n}> · <Link className="src" href={`/a/${id}/review?v=${n}`}>v{n}</Link></span>
            ))}
          </span>
        )}
        <PrintButton />
      </span>
    </div>
  );
}
