import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { createWidgetToken, revokeWidgetToken } from '@/lib/server/widget';

export const POST = handler(async (req, user) => {
  const p = z.object({ label: z.string().trim().min(1).max(40), scopes: z.array(z.enum(['read', 'watchlists'])).optional() }).safeParse(await req.json().catch(() => ({})));
  return NextResponse.json({ token: await createWidgetToken(p.success ? p.data.label : 'iPhone', user, p.success ? (p.data.scopes ?? ['read']) : ['read']) });
});

export const DELETE = handler(async (req, user) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400 });
  await revokeWidgetToken(id, user);
  return NextResponse.json({ ok: true });
});
