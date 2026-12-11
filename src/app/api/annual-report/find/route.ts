import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { edgarCandidates, webCandidates } from '@/lib/server/annual-report/find';

export const maxDuration = 180;

const Body = z.object({ listing: z.object({ symbol: z.string().min(1).max(30), name: z.string().max(200), exchange: z.string().max(80) }) });

/** Links to the latest annual report (or IPO prospectus) for a listing: SEC EDGAR first, then a web search. */
export const POST = handler(async (req) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Pick the company first.' }, { status: 400 });
  const { listing } = parsed.data;
  const edgar = await edgarCandidates(listing.symbol).catch(() => []);
  if (edgar.length) return NextResponse.json({ candidates: edgar });
  try {
    const web = await webCandidates(listing);
    if (!web.length) return NextResponse.json({ error: `Couldn't find an annual report for ${listing.name} online. Paste a link or upload the PDF instead.` }, { status: 404 });
    return NextResponse.json({ candidates: web });
  } catch (e) {
    if (e instanceof Anthropic.APIError) return NextResponse.json({ error: 'The AI search is busy or unavailable right now. Wait a minute and try again, or paste the link yourself.' }, { status: 502 });
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
});
