import { NextResponse } from 'next/server';
import { z } from 'zod';
import { alertsHandler as handler } from '@/lib/server/price-alerts-api';
import { listDevices, removeDevice, saveDevice, sendPush, vapidKeys } from '@/lib/server/push';

// Notifications on your devices: the Desk's public key, your devices, switch one on or off, or a test.

export const GET = handler(async (_req, user) => {
  const [k, devices] = await Promise.all([vapidKeys(), listDevices(user.email)]);
  return NextResponse.json({ publicKey: k.publicKey, devices });
});

const Sub = z.object({
  endpoint: z.url().startsWith('https://').max(1000),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('on'), subscription: Sub, label: z.string().max(80).nullish() }),
  z.object({ action: z.literal('off'), endpoint: z.string().max(1000) }),
  z.object({ action: z.literal('test') }),
]);

export const POST = handler(async (req, user) => {
  const p = Body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const b = p.data;
  if (b.action === 'on') {
    await saveDevice(user.email, b.subscription, b.label?.trim() || null);
    return NextResponse.json({ devices: await listDevices(user.email) });
  }
  if (b.action === 'off') {
    await removeDevice(user.email, b.endpoint);
    return NextResponse.json({ devices: await listDevices(user.email) });
  }
  try {
    const n = await sendPush(user.email, { title: 'Desk', body: 'Test alert: price alerts will arrive here.' });
    return NextResponse.json({ sent: n });
  } catch (e) {
    return NextResponse.json({ error: `Could not send: ${(e as Error).message}` }, { status: 502 });
  }
});
