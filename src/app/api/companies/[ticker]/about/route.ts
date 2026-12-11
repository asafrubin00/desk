import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { aboutFromFiling } from '@/lib/server/ai';
import { buildDataset } from '@/lib/server/build';
import { normTicker } from '@/lib/server/assessments';

export const maxDuration = 120;

/** Writes (or returns the saved) About paragraph for a company that files with the SEC. */
export const POST = handler<{ params: Promise<{ ticker: string }> }>(async (_req, _user, { params }) => {
  const { ticker } = await params;
  const t = normTicker(decodeURIComponent(ticker));
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) return NextResponse.json({ error: 'Unknown ticker.' }, { status: 400 });
  const ds = await buildDataset(t);
  const about = await aboutFromFiling(ds).catch((e) => {
    console.error('about', t, e);
    return null;
  });
  return NextResponse.json({ about });
});
