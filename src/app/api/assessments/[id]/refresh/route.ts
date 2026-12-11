import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { refreshData } from '@/lib/server/assessments';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (_req, user, { params }) => {
  const { id } = await params;
  await refreshData(id, user);
  return NextResponse.json({ ok: true });
});
