import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { audit, q } from '@/lib/server/db';
import { openAssessmentFor } from '@/lib/server/assessments';

type Ctx = { params: Promise<{ id: string }> };

// Removes an assessment from the list. Nothing is deleted; saved versions remain and it can be restored.
export const POST = handler<Ctx>(async (_req, user, { params }) => {
  const { id } = await params;
  await q('UPDATE assessments SET archived = true, updated_at = now(), updated_by = $2 WHERE id = $1', [id, user.email]);
  await audit(user.email, 'assessment.archive', id);
  return NextResponse.json({ ok: true });
});

// Restores a removed assessment, unless another assessment of the same company is open.
export const DELETE = handler<Ctx>(async (_req, user, { params }) => {
  const { id } = await params;
  const rows = await q<{ ticker: string }>('SELECT ticker FROM assessments WHERE id = $1 AND archived', [id]);
  if (!rows[0]) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const open = await openAssessmentFor(rows[0].ticker);
  if (open) return NextResponse.json({ error: `${rows[0].ticker} already has an open assessment. Remove that one first if you want this one back.`, openId: open }, { status: 409 });
  await q('UPDATE assessments SET archived = false, updated_at = now(), updated_by = $2 WHERE id = $1', [id, user.email]);
  await audit(user.email, 'assessment.restore', id);
  return NextResponse.json({ ok: true });
});
