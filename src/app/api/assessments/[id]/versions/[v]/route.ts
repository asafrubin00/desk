import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { getVersion } from '@/lib/server/assessments';

export const GET = handler<{ params: Promise<{ id: string; v: string }> }>(async (_req, _user, { params }) => {
  const { id, v } = await params;
  const version = await getVersion(id, Number(v));
  return version ? NextResponse.json(version) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
});
