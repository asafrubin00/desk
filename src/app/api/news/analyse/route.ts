import { NextResponse } from 'next/server';
import { z } from 'zod';
import { handler } from '@/lib/server/api';
import { analyseNews } from '@/lib/server/news';

export const POST = handler(async (req, user) => {
  const p = z.object({ id: z.string().regex(/^[0-9a-f]{16}$/) }).safeParse(await req.json().catch(() => ({})));
  if (!p.success) return NextResponse.json({ error: 'Invalid headline.' }, { status: 400 });
  return NextResponse.json(await analyseNews(p.data.id, user));
});
