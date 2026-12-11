import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { buildDataset } from '@/lib/server/build';
import { normTicker } from '@/lib/server/assessments';
import { leadership, ownership } from '@/lib/server/people';
import { latestHoldings } from '@/lib/people';

export const maxDuration = 120;

/** Owners and insider trades (?part=ownership, quick) or leadership read from the 10-K (?part=leadership, slower the first time). */
export const GET = handler<{ params: Promise<{ ticker: string }> }>(async (req, _user, { params }) => {
  const { ticker } = await params;
  const t = normTicker(decodeURIComponent(ticker));
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(t)) return NextResponse.json({ error: 'Unknown ticker.' }, { status: 400 });
  const own = await ownership(t);
  if (new URL(req.url).searchParams.get('part') !== 'leadership') return NextResponse.json(own);
  const ds = await buildDataset(t);
  const lead = await leadership(ds, latestHoldings(own.trades)).catch((e) => {
    console.error('leadership', t, e);
    return { executives: [], board: [], source: null, note: "Couldn't read the leadership from the annual report just now. Try again later." };
  });
  return NextResponse.json(lead);
});
