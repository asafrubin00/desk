import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { saveRules } from '@/lib/server/books';

const Rules = z.object({
  dropAlert: z.number().min(0.01).max(0.9),
  trimAt: z.number().min(1).max(10),
  cashFloor: z.number().min(0).max(0.9),
  maxSingle: z.number().min(0.01).max(1),
  minTrade: z.number().min(0).max(1e9),
});

export const POST = handler(async (req, user) => {
  const p = Rules.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues.map((i) => i.message).join(' ') }, { status: 400 });
  await saveRules(p.data, user);
  return NextResponse.json({ ok: true });
});
