import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { cacheGet } from '@/lib/server/db';
import { createFromAnnualReport } from '@/lib/server/assessments';
import type { ArExtraction } from '@/lib/annual-report';

const Body = z.object({
  id: z.string().uuid(),
  listing: z.object({ symbol: z.string().min(1).max(30), name: z.string().max(200), exchange: z.string().max(100) }),
  /** Figures typed or corrected by the reader; null removes a figure. */
  edits: z.array(z.object({ field: z.string().max(40), periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), value: z.number().finite().nullable() })).max(400),
});

/** Creates the assessment (or updates the open one for this listing) from confirmed figures. */
export const POST = handler(async (req, user) => {
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const hit = await cacheGet<ArExtraction>(`ar:read:${parsed.data.id}`, 24 * 3_600_000);
  if (!hit?.fresh) return NextResponse.json({ error: 'This reading has expired. Upload the report again.' }, { status: 410 });
  try {
    const res = await createFromAnnualReport(hit.value, parsed.data.edits, parsed.data.listing, user);
    return NextResponse.json(res);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
});
