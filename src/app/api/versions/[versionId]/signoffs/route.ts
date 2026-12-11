import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { recordSignoff } from '@/lib/server/assessments';

export const POST = handler<{ params: Promise<{ versionId: string }> }>(async (req, user, { params }) => {
  const { versionId } = await params;
  const { stance, comment } = (await req.json()) as { stance?: string; comment?: string };
  if (stance !== 'agree' && stance !== 'disagree' && stance !== 'abstain') return NextResponse.json({ error: 'Invalid stance.' }, { status: 400 });
  await recordSignoff(versionId, stance, (comment ?? '').slice(0, 2000), user);
  return NextResponse.json({ ok: true });
});
