import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { createSketch, listSketches } from '@/lib/server/sketches';
import { SketchDataSchema } from '@/lib/sketch';

export const GET = handler(async (_req, user) => NextResponse.json(await listSketches(user)));

const Create = z.object({ data: SketchDataSchema, visibility: z.enum(['private', 'shared']) });

export const POST = handler(async (req, user) => {
  const p = Create.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid sketch.', detail: p.error.message }, { status: 400 });
  return NextResponse.json(await createSketch(p.data.data, p.data.visibility, user));
});
