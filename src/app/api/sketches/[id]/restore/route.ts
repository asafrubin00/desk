import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { restoreSketch } from '@/lib/server/sketches';

type Ctx = { params: Promise<{ id: string }> };

export const POST = handler<Ctx>(async (_req, user, { params }) => {
  const s = await restoreSketch((await params).id, user);
  return s ? NextResponse.json(s) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
});
