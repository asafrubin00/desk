import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { deleteSketch, getSketch, saveSketch, SketchConflict, SketchForbidden } from '@/lib/server/sketches';
import { SketchDataSchema } from '@/lib/sketch';

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler<Ctx>(async (_req, user, { params }) => {
  const s = await getSketch((await params).id, user);
  return s ? NextResponse.json(s) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
});

const Save = z.object({ version: z.number().int(), data: SketchDataSchema.optional(), visibility: z.enum(['private', 'shared']).optional() });

export const PUT = handler<Ctx>(async (req, user, { params }) => {
  const p = Save.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid sketch.', detail: p.error.message }, { status: 400 });
  try {
    return NextResponse.json(await saveSketch((await params).id, { data: p.data.data, visibility: p.data.visibility }, p.data.version, user));
  } catch (e) {
    if (e instanceof SketchConflict) return NextResponse.json({ error: e.message, current: e.current }, { status: 409 });
    if (e instanceof SketchForbidden) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
});

export const DELETE = handler<Ctx>(async (_req, user, { params }) => {
  try {
    await deleteSketch((await params).id, user);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof SketchForbidden) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
});
