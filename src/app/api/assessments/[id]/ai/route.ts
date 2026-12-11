import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { q, audit } from '@/lib/server/db';
import { draftFromFilings } from '@/lib/server/ai';
import type { Draft } from '@/lib/assessment';

// Returns AI drafts for the client to place into empty fields. Nothing is written to
// the assessment here: the drafts are proposals the reader chooses to use.
export const POST = handler<{ params: Promise<{ id: string }> }>(async (req, user, { params }) => {
  const { id } = await params;
  const { force } = (await req.json().catch(() => ({}))) as { force?: boolean };
  const rows = await q<{ draft: Draft }>('SELECT draft FROM assessments WHERE id = $1', [id]);
  if (!rows[0]) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const ds = rows[0].draft.dataset;
  if (!ds.route.supported) return NextResponse.json({ error: `AI drafting is not offered for ${ds.route.label.toLowerCase()} in this release.` }, { status: 422 });
  const result = await draftFromFilings(ds, user.email, !!force);
  await audit(user.email, 'ai.draft', id, { model: result.model, filing: result.source.url, rejected: result.rejectedCount });
  return NextResponse.json(result);
});
