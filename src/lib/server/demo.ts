import 'server-only';

// The public demo: the same Desk with DEMO_MODE=1, no sign-in and a made-up portfolio.
//
// - Everyone starts from the same sample data; the first change a visitor makes gives them
//   their own copy for a day (see the sandbox code in db.ts).
// - AI features share a small daily allowance, so the demo can't run up a bill.
// - Things that only make sense for the owner (broker sync, backups, the phone widget, price alerts, the
//   browser extension, annual-report uploads) are switched off; see proxy.ts.

import Anthropic from '@anthropic-ai/sdk';
import { BOOK, type HoldingNotes } from '../books/types';
import type { Series } from '../calc/backtest';
import { closeOn } from '../calc/book';
import { q } from './db';
import { perUsdHistory } from './history';
import { getSeries, historyFrom } from './market';
import type { User } from './session';
import type { InstrumentInfo } from './t212';

export function demoMode(): boolean {
  return process.env.DEMO_MODE === '1';
}

export const DEMO_USER: User = { email: 'visitor@demo.desk', name: 'Demo visitor' };

// ---------------- AI allowance ----------------

export class AiAllowanceUsed extends Error {}

/** Counts one AI call against the demo's daily allowance; throws once it is used up. */
async function spendAiAllowance() {
  const cap = Number(process.env.DEMO_AI_PER_DAY ?? 40);
  const key = `demo:ai:${new Date().toISOString().slice(0, 10)}`;
  const rows = await q<{ value: number }>(
    `INSERT INTO cache (key, value, fetched_at) VALUES ($1, '1'::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = to_jsonb((cache.value #>> '{}')::int + 1), fetched_at = now()
     RETURNING value`,
    [key],
  );
  if (Number(rows[0]?.value) > cap)
    throw new AiAllowanceUsed('The demo’s AI allowance for today is used up. It resets at midnight UTC; everything else still works.');
}

/** An Anthropic client. In the demo, each call counts against the daily allowance. */
export async function aiClient(): Promise<Anthropic> {
  if (demoMode()) await spendAiAllowance();
  return new Anthropic();
}

// ---------------- the sample portfolio ----------------

interface Plan {
  ticker: string;
  name: string;
  daysAgo: number;
  gbp: number;
  notes: HoldingNotes;
}

// Made up for the demo. Sizes are in pounds; share counts are worked out from the real
// closing price on the day, so the figures look like a real account.
const BUYS: Plan[] = [
  { ticker: 'VT', name: 'Vanguard Total World Stock ETF', daysAgo: 330, gbp: 4000, notes: { bucket: 'core', target: 0.3, why: 'The whole world’s stock market in one cheap fund. The anchor the rest is measured against.', trigger: '', watch: '', plan: 'Top up with new money.' } },
  { ticker: 'MSFT', name: 'Microsoft', daysAgo: 330, gbp: 1500, notes: { bucket: 'core', target: 0.12, why: 'Office, Azure and a growing AI business, with pricing power and a strong balance sheet.', trigger: 'Azure growth below 20% for two quarters running.', watch: 'Azure growth, Copilot uptake, capex.', plan: 'Hold through results unless the trigger is hit.' } },
  { ticker: 'COST', name: 'Costco', daysAgo: 329, gbp: 1000, notes: { bucket: 'core', target: 0.08, why: 'Membership model with sticky renewals and steady store growth.', trigger: 'Renewal rate in the US and Canada below 90%.', watch: 'Comparable sales, renewal rate.', plan: 'Hold.' } },
  { ticker: 'JPM', name: 'JPMorgan Chase', daysAgo: 329, gbp: 800, notes: { bucket: 'core', target: 0.06, why: 'Best-run large US bank, earning well above its cost of capital.', trigger: 'Credit losses well above guidance.', watch: 'Net interest income, credit costs.', plan: 'Hold.' } },
  { ticker: 'NVDA', name: 'NVIDIA', daysAgo: 328, gbp: 1000, notes: { bucket: 'opportunistic', target: 0.06, why: 'The default supplier of AI computing, for as long as data-centre spending keeps growing.', trigger: 'Data-centre revenue guided down, or big customers moving to their own chips.', watch: 'Data-centre revenue, gross margin, guidance.', plan: 'Trim back to target if it runs well above it.' } },
  { ticker: 'MELI', name: 'MercadoLibre', daysAgo: 328, gbp: 700, notes: { bucket: 'opportunistic', target: 0.05, why: 'Latin America’s leading online marketplace and payments business, still growing fast.', trigger: 'Two quarters of shrinking margins without a clear reason.', watch: 'Gross merchandise volume, credit book quality.', plan: 'Add on big falls if the thesis holds.' } },
  { ticker: 'ASML', name: 'ASML', daysAgo: 250, gbp: 900, notes: { bucket: 'opportunistic', target: 0.06, why: 'Sole maker of the machines needed for the most advanced chips.', trigger: 'Orders falling for a full year.', watch: 'Bookings, China share of sales.', plan: 'Hold.' } },
  { ticker: 'V', name: 'Visa', daysAgo: 249, gbp: 1000, notes: { bucket: 'core', target: 0.07, why: 'A toll road on card spending worldwide, with very high margins.', trigger: 'Regulation that caps fees in the US.', watch: 'Payments volume, cross-border growth.', plan: 'Hold.' } },
];
const SELL = { ticker: 'NVDA', daysAgo: 120, share: 0.4 };
const DEPOSITS = [
  { daysAgo: 332, gbp: 10_000 },
  { daysAgo: 252, gbp: 2_500 },
];
const FX_COST = 0.0015; // a currency conversion fee on each trade, as at many brokers
const WATCHLIST = { name: 'Ideas', tickers: ['GOOGL', 'AMZN', 'ADBE', 'BRK.B'] };

const isoDaysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;

function rateOn(s: Series, d: string): number | null {
  let r: number | null = null;
  for (let i = 0; i < s.dates.length && s.dates[i] <= d; i++) r = s.v[i];
  return r;
}

let seeding: Promise<void> | null = null;

/** Puts the sample portfolio in the database the first time the demo runs. */
export function ensureDemoSeed(): Promise<void> {
  if (!demoMode()) return Promise.resolve();
  if (!seeding) seeding = seed().catch((e) => {
    console.error('demo seed', e);
    seeding = null;
  });
  return seeding;
}

async function seed() {
  const won = await q(`INSERT INTO settings (key, value, updated_by) VALUES ('demo:seeded', 'true'::jsonb, 'demo') ON CONFLICT (key) DO NOTHING RETURNING key`);
  if (!won.length) return;
  try {
    const gbpPerUsd = await perUsdHistory('GBP');
    const from = historyFrom();
    const prices = Object.fromEntries(await Promise.all(BUYS.map(async (b) => [b.ticker, await getSeries({ ticker: b.ticker, nasdaq: b.ticker === 'VT' ? 'etf' : 'stocks' }, from)] as const)));
    const lines: { date: string; kind: string; ticker: string | null; qty: number | null; price: number | null; amount: number; note: string | null }[] = [];
    for (const d of DEPOSITS) lines.push({ date: isoDaysAgo(d.daysAgo), kind: 'deposit', ticker: null, qty: null, price: null, amount: d.gbp, note: 'Bank transfer' });
    const held = new Map<string, number>();
    for (const b of BUYS) {
      const date = isoDaysAgo(b.daysAgo);
      const usd = closeOn(prices[b.ticker], date);
      const fx = rateOn(gbpPerUsd, date);
      if (!usd || !fx) continue;
      const gbpPrice = usd * fx;
      const qty = Math.floor((b.gbp / (gbpPrice * (1 + FX_COST))) * 1e4) / 1e4;
      held.set(b.ticker, qty);
      lines.push({ date, kind: 'buy', ticker: b.ticker, qty, price: Math.round(gbpPrice * 1e4) / 1e4, amount: -r2(qty * gbpPrice * (1 + FX_COST)), note: `Bought at ${usd.toFixed(2)} USD` });
    }
    const sellDate = isoDaysAgo(SELL.daysAgo);
    const sUsd = closeOn(prices[SELL.ticker], sellDate);
    const sFx = rateOn(gbpPerUsd, sellDate);
    const sQty = held.get(SELL.ticker);
    if (sUsd && sFx && sQty) {
      const qty = Math.floor(sQty * SELL.share * 1e4) / 1e4;
      const p = sUsd * sFx;
      lines.push({ date: sellDate, kind: 'sell', ticker: SELL.ticker, qty, price: Math.round(p * 1e4) / 1e4, amount: r2(qty * p * (1 - FX_COST)), note: `Sold at ${sUsd.toFixed(2)} USD; trimmed back towards target` });
    }
    for (let n = DEPOSITS[0].daysAgo - 30; n > 0; n -= 30) lines.push({ date: isoDaysAgo(n), kind: 'interest', ticker: null, qty: null, price: null, amount: 1.85, note: 'Interest on cash' });
    for (const l of lines.sort((a, b) => a.date.localeCompare(b.date)))
      await q(
        `INSERT INTO ledger (id, book, date, account, kind, ticker, qty, price, currency, amount, note, created_by, ext_id)
         VALUES ($1,$2,$3,'T212',$4,$5,$6,$7,'GBP',$8,$9,'sync: demo',$10)`,
        [crypto.randomUUID(), BOOK, l.date, l.kind, l.ticker, l.qty, l.price, l.amount, l.note, `demo:${l.date}:${l.kind}:${l.ticker ?? ''}`],
      );
    const instruments: Record<string, InstrumentInfo> = Object.fromEntries(
      BUYS.map((b) => [b.ticker, { t212: `${b.ticker}_US_EQ`, ticker: b.ticker, name: b.name, currency: 'USD', isin: null }]),
    );
    const notes = Object.fromEntries(BUYS.map((b) => [b.ticker, b.notes]));
    const save = (key: string, value: unknown) =>
      q(`INSERT INTO settings (key, value, updated_by) VALUES ($1, $2, 'demo') ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, JSON.stringify(value)]);
    await save('book:instruments', instruments);
    await save('book:notes', notes);
    await q(`INSERT INTO watchlists (id, name, tickers, created_by) VALUES ($1, $2, $3, 'demo') ON CONFLICT (id) DO NOTHING`, ['demo-ideas', WATCHLIST.name, JSON.stringify(WATCHLIST.tickers)]);
  } catch (e) {
    await q(`DELETE FROM ledger WHERE created_by = 'sync: demo'`).catch(() => {});
    await q(`DELETE FROM settings WHERE key = 'demo:seeded'`).catch(() => {});
    throw e;
  }
}
