import 'server-only';

// What we hold, for the heatmap: every position with its value in the account currency,
// today's move and the move since it was bought, plus cash.

import { bookDashboard } from './books';

export interface HeatItem {
  ticker: string;
  name: string;
  group: string; // "Core", "Opportunistic", "Cash"
  value: number; // account currency
  dayPct: number | null;
  dayChange: number | null; // account currency
  sincePct: number | null; // since bought
  cash: boolean;
}

export interface HeatmapData {
  asOf: string;
  currency: string;
  items: HeatItem[];
}

export async function heatmapData(): Promise<HeatmapData> {
  const d = await bookDashboard().catch(() => null);
  const items: HeatItem[] = [];
  for (const h of d?.holdings ?? []) {
    if (!h.value || h.qty <= 0) continue;
    items.push({ ticker: h.ticker, name: h.name, group: h.bucket === 'core' ? 'Core' : 'Opportunistic', value: h.value, dayPct: h.dayChangePct, dayChange: h.dayChange, sincePct: h.gainPct, cash: false });
  }
  if (d && d.summary.cash > 0) items.push({ ticker: 'Cash', name: 'Cash', group: 'Cash', value: d.summary.cash, dayPct: null, dayChange: null, sincePct: null, cash: true });
  return { asOf: new Date().toISOString(), currency: d?.currency ?? 'GBP', items };
}
