import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { createAssessment, listAssessments, openAssessmentFor } from '@/lib/server/assessments';

export const GET = handler(async () => NextResponse.json(await listAssessments()));

export const POST = handler(async (req, user) => {
  const { ticker } = (await req.json()) as { ticker?: string };
  const t = (ticker ?? '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) return NextResponse.json({ error: 'Enter a US ticker symbol, e.g. MSFT.' }, { status: 400 });
  // One open assessment per company: starting again opens the existing one.
  const existing = await openAssessmentFor(t);
  if (existing) return NextResponse.json({ id: existing, existing: true });
  const id = await createAssessment(t, user);
  return NextResponse.json({ id });
});
