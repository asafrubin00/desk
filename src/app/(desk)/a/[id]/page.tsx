import { notFound } from 'next/navigation';
import { Workspace } from '@/components/workspace/Workspace';
import { getAssessment, getPortfolio } from '@/lib/server/assessments';
import { requireUser } from '@/lib/server/session';
import { aiConfigured } from '@/lib/server/ai';
import { fitContext } from '@/lib/server/books';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/a/[id]'>) {
  const { id } = await params;
  const a = await getAssessment(id);
  return { title: a ? `${a.row.ticker} · Desk` : 'Not found' };
}

export default async function AssessmentPage({ params }: PageProps<'/a/[id]'>) {
  const user = await requireUser();
  const { id } = await params;
  const [a, portfolio, live] = await Promise.all([getAssessment(id), getPortfolio(), fitContext()]);
  if (!a) notFound();
  return (
    <Workspace
      init={{
        id,
        revision: a.row.draft_revision,
        updatedAt: a.row.updated_at,
        updatedBy: a.row.updated_by,
        createdBy: a.row.created_by,
        draft: a.row.draft,
        versions: a.versions,
        portfolio,
        live,
        user,
        aiConfigured: aiConfigured(),
      }}
    />
  );
}
