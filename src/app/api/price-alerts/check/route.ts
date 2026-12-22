import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { audit } from '@/lib/server/db';
import { checkPriceAlerts, priceAlertsOn } from '@/lib/server/price-alerts';

export const maxDuration = 300;

// Called every 10 minutes in London and US market hours by Cloud Scheduler with the same scheduler
// token as the nightly backup (BACKUP_TOKEN, sent as x-backup-token). Not reachable with
// a user session: only the token works, and only if it is set.
export async function POST(req: Request) {
  const token = process.env.BACKUP_TOKEN;
  if (!token || !priceAlertsOn()) return NextResponse.json({ error: 'Not configured.' }, { status: 404 });
  const given = Buffer.from(req.headers.get('x-backup-token') ?? '');
  const want = Buffer.from(token);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  try {
    const r = await checkPriceAlerts();
    return NextResponse.json({ checked: r.checked, fired: r.fired.length, errors: r.errors.length });
  } catch (e) {
    await audit('system', 'price-alert.check.failed', null, { error: (e as Error).message }).catch(() => {});
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
