import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { searchSymbols } from '@/lib/server/symbols';

export const GET = handler(async (req) => {
  const q = (new URL(req.url).searchParams.get('q') ?? '').slice(0, 60);
  return NextResponse.json({ results: await searchSymbols(q) });
});
