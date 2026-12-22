import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { warmHistory } from '@/lib/server/books';
import { syncT212, t212Configured } from '@/lib/server/t212';

export const maxDuration = 300;

// Called every hour by Cloud Scheduler with the BACKUP_TOKEN secret (the same token the
// nightly backup uses). Not reachable with a user session: only the token works.
export async function POST(req: Request) {
  const token = process.env.BACKUP_TOKEN;
  if (!token || !t212Configured() || process.env.DEMO_MODE === '1') return NextResponse.json({ error: 'Sync not configured.' }, { status: 404 });
  const given = Buffer.from(req.headers.get('x-backup-token') ?? '');
  const want = Buffer.from(token);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  const s = await syncT212();
  await warmHistory().catch(() => {});
  return NextResponse.json(s, { status: s.error ? 502 : 200 });
}
