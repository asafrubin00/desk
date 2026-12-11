import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { demoMode } from '@/lib/server/demo';
import { syncT212, t212Configured } from '@/lib/server/t212';

export const maxDuration = 300;

/** Pulls new trades, dividends and cash movements from Trading 212 now. */
export const POST = handler(async () => {
  if (demoMode()) return NextResponse.json({ error: 'The demo’s portfolio is made up, so there is no broker to sync with.' }, { status: 403 });
  if (!t212Configured()) return NextResponse.json({ error: 'No Trading 212 API key is set.' }, { status: 400 });
  const s = await syncT212();
  return NextResponse.json(s, { status: s.error ? 502 : 200 });
});
