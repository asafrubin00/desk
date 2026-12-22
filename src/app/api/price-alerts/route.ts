import { NextResponse } from 'next/server';
import { z } from 'zod';
import { alertsHandler as handler } from '@/lib/server/price-alerts-api';
import { BadAlert, createPriceAlert, deletePriceAlert, listPriceAlerts, rearmPriceAlert } from '@/lib/server/price-alerts';

// Your own price alerts: list, add, delete, and re-arm one that has fired.

export const GET = handler(async (_req, user) => NextResponse.json({ alerts: await listPriceAlerts(user.email) }));

const Create = z.object({
  ticker: z.string().min(1).max(20),
  direction: z.enum(['above', 'below']),
  target: z.number().positive().finite(),
  note: z.string().max(300).nullish(),
});

export const POST = handler(async (req, user) => {
  const p = Create.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Enter a ticker, above or below, and a target price.' }, { status: 400 });
  try {
    return NextResponse.json({ alert: await createPriceAlert(user, p.data) });
  } catch (e) {
    if (e instanceof BadAlert) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
});

const Rearm = z.object({ id: z.string().min(1).max(64), target: z.number().positive().finite().optional() });

export const PATCH = handler(async (req, user) => {
  const p = Rearm.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  try {
    const alert = await rearmPriceAlert(user, p.data.id, p.data.target);
    return alert ? NextResponse.json({ alert }) : NextResponse.json({ error: 'Alert not found.' }, { status: 404 });
  } catch (e) {
    if (e instanceof BadAlert) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
});

export const DELETE = handler(async (req, user) => {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  return (await deletePriceAlert(user, id)) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Alert not found.' }, { status: 404 });
});
