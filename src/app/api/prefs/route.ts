import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { setPref } from '@/lib/server/prefs';

const Body = z.object({ key: z.string().regex(/^[a-z][a-z0-9:_-]{0,80}$/i), value: z.unknown() });

export const PUT = handler(async (req, user) => {
  const p = Body.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid setting.' }, { status: 400 });
  if (JSON.stringify(p.data.value ?? null).length > 4000) return NextResponse.json({ error: 'Setting too large.' }, { status: 400 });
  await setPref(user.email, p.data.key, p.data.value ?? null);
  return NextResponse.json({ ok: true });
});
