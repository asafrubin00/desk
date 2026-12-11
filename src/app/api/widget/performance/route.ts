import { NextResponse } from 'next/server';
import { isAllowed } from '@/auth';
import { checkWidgetToken, widgetData } from '@/lib/server/widget';

// Feed for the phone widget. Authenticated by a personal access code in the
// Authorization header ("Bearer dsk_…"), not by a sign-in session; see lib/server/widget.ts.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? null;
  const who = await checkWidgetToken(token, isAllowed);
  if (!who) return NextResponse.json({ error: 'This access code is not valid. Create a new one on the Desk.' }, { status: 401 });
  try {
    const origin = process.env.AUTH_URL ?? new URL(req.url).origin;
    return NextResponse.json(await widgetData(origin), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Could not load the figures just now.' }, { status: 502 });
  }
}
