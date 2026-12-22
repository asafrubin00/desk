import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { alertMessage, reached } from '@/lib/price-alerts';

vi.mock('server-only', () => ({}));
// Web Push sends are faked: a device whose endpoint ends in /gone answers 410, /down fails.
const sentTo: string[] = [];
vi.mock('web-push', async (orig) => {
  const real = await orig<typeof import('web-push')>();
  return {
    ...real,
    sendNotification: async (sub: { endpoint: string }) => {
      if (sub.endpoint.endsWith('/gone')) throw new real.WebPushError('Gone', 410, {}, '', sub.endpoint);
      if (sub.endpoint.endsWith('/down')) throw new real.WebPushError('Down', 503, {}, '', sub.endpoint);
      sentTo.push(sub.endpoint);
      return { statusCode: 201, body: '', headers: {} };
    },
  };
});
process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-price-alerts-'));

describe('price alert rules', () => {
  it('fires at or beyond the target only', () => {
    expect(reached('above', 280, 279.99)).toBe(false);
    expect(reached('above', 280, 280)).toBe(true);
    expect(reached('above', 280, 281)).toBe(true);
    expect(reached('below', 1475, 1475.01)).toBe(false);
    expect(reached('below', 1475, 1475)).toBe(true);
    expect(reached('above', 280, null)).toBe(false);
    expect(reached('above', 280, NaN)).toBe(false);
  });

  it('writes the phone message', () => {
    const m = alertMessage({ ticker: 'CEG', direction: 'above', target: 280, note: 'Sell 9' }, 281.5, 'USD');
    expect(m.title).toBe('CEG is at or above $280.00');
    expect(m.body).toContain('$281.50');
    expect(m.body).toContain('Sell 9');
    expect(alertMessage({ ticker: 'RHM-DE', direction: 'below', target: 1500, note: null }, 1490, 'EUR').title).toBe('RHM-DE is at or below EUR 1,500.00');
    expect(alertMessage({ ticker: 'VUSA-GB', direction: 'above', target: 110, note: null }, 111, 'GBP').title).toBe('VUSA-GB is at or above £110.00');
  });
});

const anyPrice = async () => ({ price: 100, currency: 'USD', problem: null });

describe('price alerts', () => {
  const ann = { email: 'a@example.com', name: 'A' };
  const ben = { email: 'b1@example.com', name: 'B' };

  it('creates, checks once, notifies the owner, re-arms and deletes', async () => {
    const { createPriceAlert, listPriceAlerts, checkPriceAlerts, rearmPriceAlert, deletePriceAlert } = await import('@/lib/server/price-alerts');
    const ceg = await createPriceAlert(ann, { ticker: ' ceg ', direction: 'above', target: 280, note: 'Sell 9' }, anyPrice);
    expect(ceg.ticker).toBe('CEG');
    await createPriceAlert(ben, { ticker: 'ASML', direction: 'below', target: 1475 }, anyPrice);
    await expect(createPriceAlert(ann, { ticker: '', direction: 'above', target: 1 }, anyPrice)).rejects.toThrow();
    // Private to their owner.
    expect((await listPriceAlerts(ann.email)).map((a) => a.ticker)).toEqual(['CEG']);

    const prices: Record<string, number> = { CEG: 275, ASML: 1500 };
    const sent: { to: string; title: string }[] = [];
    const deps = {
      quote: async (t: string) => ({ price: prices[t], currency: 'USD', problem: null }),
      push: async (to: string, p: { title: string }) => void sent.push({ to, title: p.title }),
    };

    let r = await checkPriceAlerts(deps);
    expect(r.checked).toBe(2);
    expect(r.fired).toEqual([]);
    expect((await listPriceAlerts(ann.email))[0].last_price).toBe(275);

    prices.CEG = 280.4;
    r = await checkPriceAlerts(deps);
    expect(r.fired.map((f) => f.ticker)).toEqual(['CEG']);
    expect(sent).toEqual([{ to: ann.email, title: 'CEG is at or above $280.00' }]);
    const fired = (await listPriceAlerts(ann.email))[0];
    expect(fired.triggered_price).toBe(280.4);
    expect(fired.triggered_at).not.toBeNull();

    // Fires once: no repeat while the price stays above.
    r = await checkPriceAlerts(deps);
    expect(r.checked).toBe(1);
    expect(sent).toHaveLength(1);

    // Re-armed by its owner only.
    expect(await rearmPriceAlert(ben, ceg.id)).toBeNull();
    expect((await rearmPriceAlert(ann, ceg.id, 300))!.target).toBe(300);
    r = await checkPriceAlerts(deps);
    expect(sent).toHaveLength(1);

    expect(await deletePriceAlert(ben, ceg.id)).toBe(false);
    expect(await deletePriceAlert(ann, ceg.id)).toBe(true);
    expect(await listPriceAlerts(ann.email)).toEqual([]);
    for (const a of await listPriceAlerts(ben.email)) await deletePriceAlert(ben, a.id);
  });

  it('retries when the phone notification fails, and skips unusable prices', async () => {
    const { createPriceAlert, listPriceAlerts, checkPriceAlerts } = await import('@/lib/server/price-alerts');
    const me = { email: 'b@example.com', name: 'B' };
    await createPriceAlert(me, { ticker: 'MSFT', direction: 'below', target: 400 }, anyPrice);
    let fail = true;
    const sent: string[] = [];
    const deps = {
      quote: async () => ({ price: 390, currency: 'USD', problem: null }),
      push: async (_t: string, p: { title: string }) => {
        if (fail) throw new Error('push service responded 503');
        sent.push(p.title);
      },
    };
    let r = await checkPriceAlerts(deps);
    expect(r.errors[0].error).toContain('503');
    let [a] = await listPriceAlerts(me.email);
    expect(a.triggered_at).toBeNull();
    expect(a.last_error).toContain('503');

    fail = false;
    r = await checkPriceAlerts(deps);
    expect(sent).toEqual(['MSFT is at or below $400.00']);

    await createPriceAlert(me, { ticker: 'OLD', direction: 'above', target: 1 }, anyPrice);
    r = await checkPriceAlerts({ ...deps, quote: async () => ({ price: 5, currency: 'USD', problem: 'Last trade was 9 days ago.' }) });
    expect(r.fired).toEqual([]);
    [a] = (await listPriceAlerts(me.email)).filter((x) => x.ticker === 'OLD');
    expect(a.triggered_at).toBeNull();
    expect(a.last_error).toBe('Last trade was 9 days ago.');
  });
});

describe('adding an alert', () => {
  const me = { email: 'c@example.com', name: 'C' };

  it('refuses a ticker with no price, and keeps the price and currency it found', async () => {
    const { createPriceAlert, listPriceAlerts } = await import('@/lib/server/price-alerts');
    const none = async () => ({ price: null, currency: null, problem: 'No price available.' });
    await expect(createPriceAlert(me, { ticker: 'NOPE', direction: 'above', target: 1 }, none)).rejects.toThrow(/No price found for NOPE/);
    await expect(createPriceAlert(me, { ticker: 'NOPE', direction: 'above', target: 1 }, async () => { throw new Error('down'); })).rejects.toThrow(/No price found/);
    expect(await listPriceAlerts(me.email)).toEqual([]);
    const a = await createPriceAlert(me, { ticker: 'vusa.gb', direction: 'above', target: 110 }, async () => ({ price: 101.5, currency: 'GBP', problem: null }));
    expect(a).toMatchObject({ ticker: 'VUSA-GB', last_price: 101.5, currency: 'GBP' });
  });

  it('reads a plain ticker as the listing held in the portfolio, only when that is unambiguous', async () => {
    const { createPriceAlert } = await import('@/lib/server/price-alerts');
    const { q } = await import('@/lib/server/db');
    const hold = (t: string) => q(`INSERT INTO ledger (id, book, date, account, kind, ticker, qty, amount, created_by) VALUES ($1, 'main', '2026-01-05', 'T212', 'buy', $2, 1, -1, 'test')`, [crypto.randomUUID(), t]);
    await hold('XYZ-GB');
    expect((await createPriceAlert(me, { ticker: 'XYZ', direction: 'above', target: 1 }, anyPrice)).ticker).toBe('XYZ-GB');
    expect((await createPriceAlert(me, { ticker: 'XY', direction: 'above', target: 1 }, anyPrice)).ticker).toBe('XY');
    await hold('XYZ');
    expect((await createPriceAlert(me, { ticker: 'XYZ', direction: 'above', target: 1 }, anyPrice)).ticker).toBe('XYZ');
  });

  it('uses the live quote, never the saved dashboard price, when the live feed answers', async () => {
    const { alertQuote } = await import('@/lib/server/price-alerts');
    const today = new Date().toISOString();
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (u: string) => {
      asked.push(new URL(String(u)).host);
      return Response.json({ FormattedQuoteResult: { FormattedQuote: [{ last: '501.20', currencyCode: 'USD', last_time: today, name: 'Microsoft' }] } });
    }) as typeof fetch;
    try {
      expect(await alertQuote('MSFT')).toEqual({ price: 501.2, currency: 'USD', problem: null });
    } finally {
      globalThis.fetch = real;
    }
    expect(asked).toEqual(['quote.cnbc.com']);
  });
});

describe('the demo and the check route', () => {
  it('needs the scheduler token, and does not exist in the demo', async () => {
    const { POST } = await import('@/app/api/price-alerts/check/route');
    const call = (token?: string) => POST(new Request('https://desk.example/api/price-alerts/check', { method: 'POST', headers: token ? { 'x-backup-token': token } : {} }));
    expect((await call('x')).status).toBe(404); // no token configured
    process.env.BACKUP_TOKEN = 'secret-token';
    try {
      expect((await call()).status).toBe(403);
      expect((await call('wrong-token!')).status).toBe(403);
      process.env.DEMO_MODE = '1';
      expect((await call('secret-token')).status).toBe(404);
    } finally {
      delete process.env.DEMO_MODE;
      delete process.env.BACKUP_TOKEN;
    }
  });
});

describe('the price an alert is checked against', () => {
  const withFetch = async <T>(reply: (host: string) => Response, fn: () => Promise<T>) => {
    const real = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (u: string) => {
      const host = new URL(String(u)).host;
      asked.push(host);
      return reply(host);
    }) as typeof fetch;
    try {
      return { out: await fn(), asked };
    } finally {
      globalThis.fetch = real;
    }
  };
  /** A price the dashboards saved earlier, long past its refresh time. */
  const savePrice = async (ticker: string, price: number) => {
    const { cacheSet } = await import('@/lib/server/db');
    const from = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
    const at = new Date().toISOString();
    await cacheSet(`mkt:v2:${ticker}:${from}`, { symbol: ticker, points: [{ date: at.slice(0, 10), close: price }], last: price, lastAt: at, prevClose: null, source: 'CNBC' });
  };

  it('is never a saved price, even when every live source refuses', async () => {
    const { checkPriceAlerts, createPriceAlert, listPriceAlerts } = await import('@/lib/server/price-alerts');
    const me = { email: 'saved@example.com', name: 'S' };
    await savePrice('KO', 300);
    await createPriceAlert(me, { ticker: 'KO', direction: 'above', target: 200 }, anyPrice);
    const sent: string[] = [];
    await withFetch(() => new Response('', { status: 403 }), () => checkPriceAlerts({ push: async (to) => void sent.push(to) }));
    expect(sent).toEqual([]);
    const [a] = await listPriceAlerts(me.email);
    expect(a.triggered_at).toBeNull();
    expect(a.last_error).toMatch(/No price is available for KO/);
  });
});

describe('phone notifications', () => {
  const sub = (end: string) => ({ endpoint: `https://push.example/${end}`, keys: { p256dh: 'BPtestkey-0123456789', auth: 'auth-01234' } });

  it('keeps one key pair, sends to each device, drops gone ones, and needs at least one delivery', async () => {
    const { vapidKeys, saveDevice, listDevices, removeDevice, sendPush } = await import('@/lib/server/push');
    const k = await vapidKeys();
    expect(k.publicKey.length).toBeGreaterThan(40);
    expect((await vapidKeys()).publicKey).toBe(k.publicKey);

    const me = 'p@example.com';
    await expect(sendPush(me, { title: 't', body: 'b' })).rejects.toThrow(/No phone/);

    await saveDevice(me, sub('phone'), 'iPhone');
    await saveDevice(me, sub('gone'), 'Old iPhone');
    await saveDevice('otheb1@example.com', sub('theirs'), 'Mac');
    expect(await sendPush(me, { title: 't', body: 'b' })).toBe(1);
    expect(sentTo).toEqual(['https://push.example/phone']);
    expect((await listDevices(me)).map((d) => d.label)).toEqual(['iPhone']); // 410 removed

    // Only the owner can switch a device off.
    expect(await removeDevice('otheb1@example.com', sub('phone').endpoint)).toBe(false);
    expect(await removeDevice(me, sub('phone').endpoint)).toBe(true);
    await saveDevice(me, sub('down'), 'iPhone');
    await expect(sendPush(me, { title: 't', body: 'b' })).rejects.toThrow(/503/);
    expect(await listDevices(me)).toHaveLength(1); // a temporary failure keeps the device
  });
});
