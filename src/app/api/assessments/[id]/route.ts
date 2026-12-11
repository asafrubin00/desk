import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { getAssessment, saveDraft } from '@/lib/server/assessments';

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler<Ctx>(async (_req, _user, { params }) => {
  const { id } = await params;
  const a = await getAssessment(id);
  return a ? NextResponse.json(a) : NextResponse.json({ error: 'Not found.' }, { status: 404 });
});

// Only our inputs are accepted from the browser; reported data stays server-owned.
const Edit = z.object({
  revision: z.number().int(),
  assumptions: z.record(z.string(), z.unknown()),
  answers: z.record(z.string(), z.object({ text: z.string().max(20_000), origin: z.enum(['human', 'ai', 'ai-accepted']) }).passthrough()),
  fit: z.object({
    book: z.enum(['live', 'plan']).optional(),
    sleeve: z.enum(['core', 'active', 'asymmetric']).nullable(),
    bucket: z.enum(['core', 'opportunistic']).nullable().optional(),
    positionPct: z.number().min(0).max(1).nullable(),
    sector: z.string().max(100).optional(),
  }),
  decision: z.object({
    choice: z.enum(['buy', 'watch', 'pass']).nullable(),
    entryLow: z.number().positive().nullable(),
    entryHigh: z.number().positive().nullable(),
    sizePct: z.number().min(0).max(1).nullable(),
    fundingSource: z.string().max(500).optional(),
    owner: z.string().max(200),
    nextReview: z.string().max(20),
  }),
});

export const PUT = handler<Ctx>(async (req, user, { params }) => {
  const { id } = await params;
  const parsed = Edit.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid assessment data.', detail: parsed.error.message }, { status: 400 });
  const { revision, ...edit } = parsed.data;
  const next = await saveDraft(id, edit as never, revision, user);
  return NextResponse.json({ revision: next });
});
