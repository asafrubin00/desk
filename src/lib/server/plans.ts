import 'server-only';

import type { HoldingMeta } from '../books/types';
import { holdingMeta, listEntries } from './books';
import { AGREED, rulesFromText, type ResultsPlan } from '../plans';
import { audit, q } from './db';
import type { User } from './session';

/** A starting plan from one agreed by hand, or the holding's notes; null if there is nothing. */
export function seededPlan(ticker: string, h?: HoldingMeta | null): ResultsPlan | null {
  const a = AGREED[ticker];
  if (a) return { lookFor: a.lookFor, rules: a.rules, note: `${a.note} ${a.agreed}.`.trim(), updatedBy: null, updatedAt: null, draft: true };
  if (!h || h.reports === false || !h.watch || /^n\/a/i.test(h.watch)) return null;
  const rules = rulesFromText(h.plan);
  if (h.trigger) rules.push({ action: 'Review', when: `Sell trigger: ${h.trigger}` });
  return {
    lookFor: h.watch.split(/;\s*/).map((s) => s.trim().replace(/\.$/, '')).filter(Boolean),
    rules: rules.length ? rules : [{ action: 'Hold', when: h.plan }],
    note: 'Started from the holding’s notes. Edit it to make it yours.',
    updatedBy: null,
    updatedAt: null,
    draft: true,
  };
}

export async function getPlan(ticker: string): Promise<ResultsPlan | null> {
  const rows = await q<{ plan: Omit<ResultsPlan, 'updatedBy' | 'updatedAt' | 'draft'>; updated_by: string; updated_at: string | Date }>(
    'SELECT plan, updated_by, updated_at FROM plans WHERE ticker = $1',
    [ticker],
  ).catch(() => []);
  const r = rows[0];
  if (r) return { ...r.plan, updatedBy: r.updated_by, updatedAt: new Date(r.updated_at).toISOString(), draft: false };
  return seededPlan(ticker, (await heldMeta())[ticker]);
}

export async function allPlans(): Promise<Record<string, ResultsPlan>> {
  const out: Record<string, ResultsPlan> = {};
  for (const h of Object.values(await heldMeta())) {
    const p = seededPlan(h.ticker, h);
    if (p) out[h.ticker] = p;
  }
  for (const t of Object.keys(AGREED)) out[t] ??= seededPlan(t)!;
  const rows = await q<{ ticker: string; plan: Omit<ResultsPlan, 'updatedBy' | 'updatedAt' | 'draft'>; updated_by: string; updated_at: string | Date }>('SELECT ticker, plan, updated_by, updated_at FROM plans').catch(() => []);
  for (const r of rows) out[r.ticker] = { ...r.plan, updatedBy: r.updated_by, updatedAt: new Date(r.updated_at).toISOString(), draft: false };
  return out;
}

/** Notes on everything in the portfolio's record. */
async function heldMeta(): Promise<Record<string, HoldingMeta>> {
  const tickers = [...new Set((await listEntries().catch(() => [])).filter((e) => e.ticker && e.kind === 'buy').map((e) => e.ticker!))];
  return holdingMeta(tickers).catch(() => ({}));
}

export async function savePlan(ticker: string, plan: Pick<ResultsPlan, 'lookFor' | 'rules' | 'note'>, user: User): Promise<ResultsPlan> {
  const clean = {
    lookFor: plan.lookFor.map((s) => s.trim()).filter(Boolean).slice(0, 12),
    rules: plan.rules.map((r) => ({ action: r.action.trim().slice(0, 40), when: r.when.trim().slice(0, 600) })).filter((r) => r.action && r.when).slice(0, 10),
    note: plan.note.trim().slice(0, 1000),
  };
  await q(
    `INSERT INTO plans (ticker, plan, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (ticker) DO UPDATE SET plan = EXCLUDED.plan, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [ticker, JSON.stringify(clean), user.email],
  );
  await audit(user.email, 'plan.save', null, { ticker, ...clean });
  return { ...clean, updatedBy: user.email, updatedAt: new Date().toISOString(), draft: false };
}

export async function deletePlan(ticker: string, user: User) {
  await q('DELETE FROM plans WHERE ticker = $1', [ticker]);
  await audit(user.email, 'plan.reset', null, { ticker });
}
