import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { saveVersion } from '@/lib/server/assessments';

export const POST = handler<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const { note } = (await req.json()) as { note?: string };
  const version = await saveVersion(id, (note ?? '').slice(0, 2000), user);
  return NextResponse.json({ version });
});
