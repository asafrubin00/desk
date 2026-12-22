'use client';

import { useEffect, useState } from 'react';
import { money, type Direction, type PriceAlert } from '@/lib/price-alerts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Hand-formatted (UTC) so server and browser render the same text.
const stamp = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}, ${iso.slice(11, 16)} UTC`;
const px = (n: number | null, currency: string | null) => (n == null ? '–' : money(n, currency));

interface Device {
  endpoint: string;
  label: string | null;
  created_at: string;
  last_ok_at: string | null;
}

function keyBytes(base64url: string) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Device';
}

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status}).`);
  return json as T;
}

export function PriceAlerts({ initial, devices: initialDevices, publicKey }: { initial: PriceAlert[]; devices: Device[]; publicKey: string }) {
  const [alerts, setAlerts] = useState(initial);
  const [devices, setDevices] = useState(initialDevices);
  // What this device can do: worked out in the browser after the first render.
  const [here, setHere] = useState<{ supported: boolean; ios: boolean; standalone: boolean; endpoint: string | null } | null>(null);
  const [ticker, setTicker] = useState('');
  const [direction, setDirection] = useState<Direction>('above');
  const [target, setTarget] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [setup, setSetup] = useState(initialDevices.length === 0);

  useEffect(() => {
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const found: Promise<PushSubscription | null> = supported
      ? navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).then((reg) => reg.pushManager.getSubscription())
      : Promise.resolve(null);
    found
      .then((sub) => setHere({ supported, ios, standalone, endpoint: sub?.endpoint ?? null }))
      .catch(() => setHere({ supported, ios, standalone, endpoint: null }));
  }, []);

  const onHere = !!here?.endpoint && devices.some((d) => d.endpoint === here.endpoint);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const t = Number(target.replace(/[,\s$£]/g, ''));
      const { alert } = await call<{ alert: PriceAlert }>('/api/price-alerts', 'POST', { ticker, direction, target: t, note: note || null });
      setAlerts((a) => [alert, ...a]);
      setTicker('');
      setTarget('');
      setNote('');
    });
  const remove = (id: string) =>
    run(async () => {
      await call('/api/price-alerts?id=' + encodeURIComponent(id), 'DELETE');
      setAlerts((a) => a.filter((x) => x.id !== id));
    });
  const rearm = (id: string) =>
    run(async () => {
      const { alert } = await call<{ alert: PriceAlert }>('/api/price-alerts', 'PATCH', { id });
      setAlerts((a) => [alert, ...a.filter((x) => x.id !== id)]);
    });
  const turnOn = () =>
    run(async () => {
      // Must follow straight from the tap: iPhones only ask for permission then.
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notifications are blocked for the Desk. Allow them in Settings, then try again.');
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const { devices } = await call<{ devices: Device[] }>('/api/price-alerts/phone', 'POST', { action: 'on', subscription: sub.toJSON(), label: deviceLabel() });
      setDevices(devices);
      setHere((h) => (h ? { ...h, endpoint: sub.endpoint } : h));
      setMsg('Notifications are on for this device.');
    });
  const turnOff = (endpoint: string) =>
    run(async () => {
      if (endpoint === here?.endpoint) {
        const reg = await navigator.serviceWorker.ready;
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        setHere((h) => (h ? { ...h, endpoint: null } : h));
      }
      const { devices } = await call<{ devices: Device[] }>('/api/price-alerts/phone', 'POST', { action: 'off', endpoint });
      setDevices(devices);
    });
  const test = () =>
    run(async () => {
      const { sent } = await call<{ sent: number }>('/api/price-alerts/phone', 'POST', { action: 'test' });
      setMsg(`Test sent to ${sent} device${sent === 1 ? '' : 's'}. It should appear within a few seconds.`);
    });

  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-4 flex-wrap">
        <div>
          <h2 className="font-serif text-2xl text-ink">Price alerts</h2>
          <p className="text-sm text-ink-2">Sent to your phone when a price reaches your target. Checked about every 10 minutes while London or New York is open; prices can be up to about 15 minutes old. London listings end in -GB (e.g. VUSA-GB), priced in pounds, not pence.</p>
        </div>
        <button onClick={() => setSetup((s) => !s)} className="text-sm text-link">
          {setup ? 'Hide phone set-up' : 'Phone set-up'}
        </button>
      </div>

      {setup && (
        <div className="rounded border border-rule p-4 text-sm space-y-3">
          <p className="text-ink">Get alerts on your phone</p>
          {!here ? null : here.ios && !here.standalone ? (
            <ol className="list-decimal pl-5 space-y-1 text-ink-2">
              <li>
                In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.
              </li>
              <li>Open the Desk from the new Home Screen icon and sign in.</li>
              <li>
                Come back to <b>Alerts</b>, open Phone set-up and tap <b>Turn on notifications</b>.
              </li>
            </ol>
          ) : !here.supported ? (
            <p className="text-ink-2">This browser can&apos;t show Desk notifications. On iPhone, add the Desk to your Home Screen from Safari and open it from there.</p>
          ) : onHere ? (
            <p className="text-ink-2">Notifications are on for this device.</p>
          ) : (
            <div className="space-y-1">
              <button onClick={turnOn} disabled={busy} className="px-3 py-1.5 rounded bg-ink text-paper font-medium disabled:opacity-50">
                Turn on notifications
              </button>
              <p className="text-xs text-muted">Do this on each phone or computer that should get your alerts.</p>
            </div>
          )}
          {devices.length > 0 && (
            <div className="space-y-1">
              <p className="text-ink-2">Your devices with notifications on:</p>
              <ul className="space-y-1">
                {devices.map((d) => (
                  <li key={d.endpoint} className="flex items-center gap-3">
                    <span className="text-ink">
                      {d.label ?? 'Device'}
                      {d.endpoint === here?.endpoint ? ' (this one)' : ''}
                    </span>
                    <span className="text-xs text-muted">since {stamp(d.created_at)}</span>
                    <button onClick={() => turnOff(d.endpoint)} disabled={busy} className="text-xs text-muted hover:text-ink disabled:opacity-50">
                      Turn off
                    </button>
                  </li>
                ))}
              </ul>
              <button onClick={test} disabled={busy} className="text-link disabled:opacity-50">
                Send a test alert
              </button>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="flex items-center gap-2 flex-wrap text-sm"
      >
        <input className="field-input px-2 py-1.5 w-24 uppercase" placeholder="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} aria-label="Ticker" required />
        <select className="field-input px-2 py-1.5" value={direction} onChange={(e) => setDirection(e.target.value as Direction)} aria-label="Direction">
          <option value="above">at or above</option>
          <option value="below">at or below</option>
        </select>
        <input className="field-input px-2 py-1.5 w-28" placeholder="Price" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Target price" required />
        <input className="field-input px-2 py-1.5 flex-1 min-w-48" placeholder="Note (optional), e.g. trim a third" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" maxLength={300} />
        <button type="submit" disabled={busy} className="px-3 py-1.5 rounded bg-ink text-paper font-medium disabled:opacity-50">
          Add alert
        </button>
      </form>
      {msg && <p className="text-sm text-ink-2">{msg}</p>}

      {alerts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted border-b border-rule">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Alert</th>
                <th className="px-3 py-2 text-right font-medium">Last price</th>
                <th className="px-3 py-2 text-left font-medium">Status</th>
                <th className="px-3 py-2 text-left font-medium">Note</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id} className="border-b border-rule align-top">
                  <td className="px-3 py-2 whitespace-nowrap text-ink">
                    <b>{a.ticker}</b> {a.direction === 'above' ? '≥' : '≤'} {px(a.target, a.currency)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{px(a.triggered_price ?? a.last_price, a.currency)}</td>
                  <td className="px-3 py-2">
                    {a.triggered_at ? (
                      <span className="text-ink">Fired {stamp(a.triggered_at)}</span>
                    ) : (
                      <span className="text-ink-2">Watching{a.last_checked_at ? `, checked ${stamp(a.last_checked_at)}` : ''}</span>
                    )}
                    {a.last_error && <div className="text-xs text-bad">{a.last_error}</div>}
                  </td>
                  <td className="px-3 py-2 text-ink-2">{a.note}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-right space-x-3">
                    {a.triggered_at && (
                      <button onClick={() => rearm(a.id)} disabled={busy} className="text-link disabled:opacity-50">
                        Re-arm
                      </button>
                    )}
                    <button onClick={() => remove(a.id)} disabled={busy} className="text-muted hover:text-ink disabled:opacity-50">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
