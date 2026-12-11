import { NextResponse } from 'next/server';
import { handler } from '@/lib/server/api';
import { getFxPerUsd } from '@/lib/server/price';

export const GET = handler(async (req) => {
  const ccy = new URL(req.url).searchParams.get('ccy') ?? 'GBP';
  if (!/^[A-Z]{3}$/.test(ccy)) return NextResponse.json({ error: 'Invalid currency.' }, { status: 400 });
  return NextResponse.json(await getFxPerUsd(ccy));
});
