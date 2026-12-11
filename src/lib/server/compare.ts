import 'server-only';

// Side-by-side comparison of up to four companies, built from the same company profiles
// the company pages use, so every figure matches what those pages show.

import { companyProfile } from './profile';
import { fundamentals } from './universe';

export const MAX_COMPARE = 4;

export interface CompareCompany {
  ticker: string;
  name: string;
  sector: string | null;
  country: string | null;
  basis: 'sec' | 'annual-report' | 'market-only';
  price: number | null;
  currency: string;
  history: { date: string; close: number }[];
  /** Financial years, oldest first, money in USD. */
  annual: { label: string; end: string; values: Record<string, number | null> }[];
  /** Numbers for the comparison table; null where unknown. Money in USD. */
  m: Record<string, number | null>;
  consensus: string | null;
  fyLabel: string | null; // the financial year the revenue and margins are for
  exposure: string[];
  nextResults: string | null;
  error: string | null;
}

const ret = (h: { date: string; close: number }[], from: string) => {
  const last = h.at(-1);
  const base = [...h].reverse().find((p) => p.date <= from);
  return last && base && base.close > 0 ? last.close / base.close - 1 : null;
};
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export async function compareData(tickers: string[]): Promise<CompareCompany[]> {
  const list = tickers.slice(0, MAX_COMPARE);
  const [profiles, funda] = await Promise.all([
    Promise.all(list.map((t) => companyProfile(t).then((p) => ({ p, e: null as string | null })).catch((e) => ({ p: null, e: (e as Error).message })))),
    fundamentals(list.map((t) => ({ ticker: t, fund: false }))).catch(() => ({}) as Awaited<ReturnType<typeof fundamentals>>),
  ]);
  return list.map((t, i): CompareCompany => {
    const { p, e } = profiles[i];
    const f = (funda as Record<string, { sector: string | null; country: string | null; marketCap: number | null; pe: number | null; fwdPe: number | null }>)[t];
    if (!p) return { ticker: t, name: t, sector: null, country: null, basis: 'market-only', price: null, currency: 'USD', history: [], annual: [], m: {} as Record<string, number | null>, consensus: null, fyLabel: null, exposure: [], nextResults: null, error: e ?? 'Could not load this company.' };
    const h = p.history;
    const end = h.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
    const fy = p.annual.at(-1);
    const prior = p.annual.at(-2);
    const v = (k: string) => fy?.values[k] ?? null;
    const rev = v('revenue');
    const ratio = (a: number | null, b: number | null) => (a !== null && b ? a / b : null);
    const bal = new Map((p.balance?.lines ?? []).map((l) => [l.label, l.value]));
    const cash = (bal.get('Cash and equivalents') ?? 0) + (bal.get('Short-term investments') ?? 0);
    const debt = (bal.get('Debt due within a year') ?? 0) + (bal.get('Long-term debt') ?? 0);
    const pos = p.position;
    const exposure = [
      ...(pos.held ? [`Held, ${pos.held.bucket}${pos.held.weight !== null ? `, ${(pos.held.weight * 100).toFixed(1)}%` : ''}`] : []),
      ...(pos.plan ? ['In the plan'] : []),
      ...pos.watchlists.map((w) => `Watchlist: ${w}`),
    ];
    const target = p.analyst?.target ?? null;
    return {
      ticker: p.ticker,
      name: p.name,
      sector: f?.sector ?? p.summary?.sector ?? null,
      country: f?.country ?? null,
      basis: p.basis,
      price: p.quote.price,
      currency: p.quote.currency,
      history: h,
      annual: p.annual.map((r) => ({ label: r.label, end: r.end, values: r.values })),
      m: {
        marketCap: f?.marketCap ?? p.summary?.marketCap ?? null,
        pe: f?.pe ?? null,
        fwdPe: f?.fwdPe ?? null,
        yield: p.summary?.yieldPct !== null && p.summary?.yieldPct !== undefined ? p.summary.yieldPct / 100 : null,
        revenue: rev,
        revenueGrowth: rev !== null && prior?.values.revenue ? rev / prior.values.revenue - 1 : null,
        operatingMargin: ratio(v('operatingIncome'), rev),
        netMargin: ratio(v('netIncome'), rev),
        fcf: v('fcf'),
        fcfMargin: ratio(v('fcf'), rev),
        netCash: p.balance ? cash - debt : null,
        day: p.quote.changePct,
        m1: ret(h, shift(end, -30)),
        ytd: ret(h, `${Number(end.slice(0, 4)) - 1}-12-31`),
        y1: ret(h, shift(end, -365)),
        // Five years back; the history starts a few days short of that, so its first close is used if within two weeks.
        y5: h.length && h[0].date <= shift(end, -5 * 365 + 14) ? ret(h, h[0].date > shift(end, -5 * 365) ? h[0].date : shift(end, -5 * 365)) : null,
        upside: target && p.quote.price && p.quote.currency === 'USD' ? target / p.quote.price - 1 : null,
      },
      consensus: p.analyst?.consensus ?? null,
      fyLabel: fy?.label ?? null,
      exposure,
      nextResults: pos.nextResults?.date ?? null,
      error: null,
    };
  });
}
