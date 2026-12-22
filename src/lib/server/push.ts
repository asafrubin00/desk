import 'server-only';

// Phone notifications by Web Push: the Desk added to a phone's Home Screen (iPhone, iOS
// 16.4 or later) or any browser that supports it can switch on notifications, and the
// Desk sends to every device a person has switched on.
//
// The Desk's own key pair (VAPID) is made the first time it is needed and kept in the
// settings table, so there is no secret to set up. Replacing it would switch off every
// device, so it is never regenerated once stored.

import { generateVAPIDKeys, sendNotification, WebPushError } from 'web-push';
import { audit, q } from './db';

interface Keys {
  publicKey: string;
  privateKey: string;
}

let keys: Keys | null = null;

export async function vapidKeys(): Promise<Keys> {
  if (keys) return keys;
  const fresh = generateVAPIDKeys();
  // Insert only if none exists, then read back whichever won.
  await q(`INSERT INTO settings (key, value, updated_by) VALUES ('webpush:vapid', $1, 'system') ON CONFLICT (key) DO NOTHING`, [JSON.stringify(fresh)]);
  const [row] = await q<{ value: Keys }>(`SELECT value FROM settings WHERE key = 'webpush:vapid'`);
  keys = row.value;
  return keys;
}

// Push services want a contact address with each message; it must be https (or mailto).
const subject = () => (process.env.AUTH_URL?.startsWith('https://') ? process.env.AUTH_URL : 'https://github.com/asafrubin00/desk');

export interface DeviceSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface Device {
  endpoint: string;
  label: string | null;
  created_at: string;
  last_ok_at: string | null;
}

/** Switches notifications on for one device (or refreshes it). A device belongs to one person. */
export async function saveDevice(email: string, sub: DeviceSubscription, label: string | null): Promise<void> {
  await q(
    `INSERT INTO push_devices (endpoint, email, p256dh, auth, label) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (endpoint) DO UPDATE SET email = EXCLUDED.email, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, label = EXCLUDED.label`,
    [sub.endpoint, email.toLowerCase(), sub.keys.p256dh, sub.keys.auth, label],
  );
  await audit(email, 'push.device.on', null, { label });
}

export async function removeDevice(email: string, endpoint: string): Promise<boolean> {
  const r = await q(`DELETE FROM push_devices WHERE endpoint = $1 AND email = $2 RETURNING endpoint`, [endpoint, email.toLowerCase()]);
  if (r.length) await audit(email, 'push.device.off', null, null);
  return r.length > 0;
}

export async function listDevices(email: string): Promise<Device[]> {
  const rows = await q<{ endpoint: string; label: string | null; created_at: string | Date; last_ok_at: string | Date | null }>(
    `SELECT endpoint, label, created_at, last_ok_at FROM push_devices WHERE email = $1 ORDER BY created_at`,
    [email.toLowerCase()],
  );
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString(), last_ok_at: r.last_ok_at ? new Date(r.last_ok_at).toISOString() : null }));
}

export interface Push {
  title: string;
  body: string;
  /** Desk path opened when the notification is tapped. */
  url?: string;
  urgent?: boolean;
}

/**
 * Sends to every device the person has switched on and returns how many took it.
 * Throws if none did (no devices, or all failed), so the caller can try again later.
 * Devices the push service says are gone (404/410) are removed.
 */
export async function sendPush(email: string, p: Push): Promise<number> {
  const devices = await q<{ endpoint: string; p256dh: string; auth: string }>(`SELECT endpoint, p256dh, auth FROM push_devices WHERE email = $1`, [email.toLowerCase()]);
  if (!devices.length) throw new Error('No phone has notifications switched on. Turn them on from the Alerts page on your phone.');
  const k = await vapidKeys();
  const payload = JSON.stringify({ title: p.title, body: p.body, url: p.url ?? '/alerts' });
  let ok = 0;
  const errors: string[] = [];
  for (const d of devices) {
    try {
      await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, {
        vapidDetails: { subject: subject(), publicKey: k.publicKey, privateKey: k.privateKey },
        TTL: 6 * 3600,
        urgency: p.urgent ? 'high' : 'normal',
        timeout: 10_000,
      });
      ok++;
      await q(`UPDATE push_devices SET last_ok_at = now() WHERE endpoint = $1`, [d.endpoint]);
    } catch (e) {
      const status = e instanceof WebPushError ? e.statusCode : null;
      if (status === 404 || status === 410) await q(`DELETE FROM push_devices WHERE endpoint = $1`, [d.endpoint]);
      errors.push(status ? `push service responded ${status}` : (e as Error).message);
    }
  }
  if (!ok) throw new Error(errors.join('; ') || 'Not delivered.');
  return ok;
}
