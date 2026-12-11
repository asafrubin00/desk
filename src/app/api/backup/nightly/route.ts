import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { audit } from '@/lib/server/db';
import { writeToBucket } from '@/lib/server/backup';

// Called once a night by Cloud Scheduler with the BACKUP_TOKEN secret. Not reachable with
// a user session: only the token works, and only if both settings exist.
export async function POST(req: Request) {
  const token = process.env.BACKUP_TOKEN;
  const bucket = process.env.BACKUP_BUCKET;
  if (!token || !bucket) return NextResponse.json({ error: 'Backups not configured.' }, { status: 404 });
  const given = Buffer.from(req.headers.get('x-backup-token') ?? '');
  const want = Buffer.from(token);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  try {
    const r = await writeToBucket(bucket);
    await audit('system', 'backup.nightly', null, r);
    return NextResponse.json(r);
  } catch (e) {
    await audit('system', 'backup.failed', null, { error: (e as Error).message }).catch(() => {});
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
