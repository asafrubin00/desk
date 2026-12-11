// Alerts: the few things worth a look today, in plain words.
// Pure: built from a dashboard's numbers. Each alert has a stable key so its history
// (when it first appeared, when it cleared) can be kept; see lib/server/alerts.ts.

import type { BookDashboard } from '../server/books';

export type AlertKind = 'review' | 'flag' | 'upcoming' | 'data';

export const ALERT_LABEL: Record<AlertKind, string> = { review: 'Review', flag: 'Flag', upcoming: 'Upcoming', data: 'Data' };

export interface AttentionItem {
  key: string;
  book: 'main';
  kind: AlertKind;
  title: string;
  body: string;
  /** Title kept in the alert history, when the live one is time-relative ("reports in 3 days"). */
  logTitle?: string;
  /** Extra lines shown on the alert's detail view. */
  detail?: string[];
  href?: string;
}

const daysTo = (iso: string, now: Date) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dm = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;

export function bookAttention(d: Pick<BookDashboard, 'holdings' | 'cashShare' | 'rules' | 'dataProblems' | 'sync' | 'reconcile'>, now = new Date()): AttentionItem[] {
  const out: AttentionItem[] = [];
  const R = d.rules;
  for (const h of d.holdings) {
    for (const a of h.alerts) {
      if (a.kind === 'drop')
        out.push({
          key: `main:drop:${h.ticker}`, book: 'main', kind: 'review',
          title: `${h.name} more than ${Math.round(R.dropAlert * 100)}% below cost`,
          body: h.trigger ? `Check against the sell trigger: ${h.trigger}` : 'No sell trigger written yet. Worth deciding what would make you sell.',
          detail: h.why ? [`Why I own it: ${h.why}`] : undefined,
          href: '/portfolio#holdings',
        });
      if (a.kind === 'trim')
        out.push({ key: `main:trim:${h.ticker}`, book: 'main', kind: 'flag', title: `${h.name} above ${R.trimAt}x target weight`, body: a.text, href: '/portfolio#holdings' });
    }
  }
  for (const h of d.holdings) {
    if (!h.earnings) continue;
    const n = daysTo(h.earnings.date, now);
    if (n < 0 || n > 7) continue;
    const whenTxt = n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
    out.push({
      key: `main:results:${h.ticker}:${h.earnings.date}`, book: 'main', kind: 'upcoming',
      title: `${h.name} reports ${whenTxt}${h.earnings.confirmed ? '' : ' (estimated)'}`,
      logTitle: `${h.name} results, ${dm(h.earnings.date)}${h.earnings.confirmed ? '' : ' (estimated)'}`,
      body: [h.watch && `Key data: ${h.watch}`, h.plan && `Action: ${h.plan}`].filter(Boolean).join(' ') || 'No notes on what to watch yet.',
      detail: [`Results date: ${dm(h.earnings.date)}${h.earnings.confirmed ? '' : ' (estimated)'}${h.earnings.time ? `, ${h.earnings.time}` : ''}.`],
      href: '/portfolio#results',
    });
  }
  if (R.cashFloor > 0 && d.cashShare < R.cashFloor)
    out.push({ key: 'main:cash-floor', book: 'main', kind: 'flag', title: `Cash below the ${(R.cashFloor * 100).toFixed(0)}% floor`, body: `Cash is ${(d.cashShare * 100).toFixed(1)}% of the portfolio.` });
  if (d.sync.error)
    out.push({ key: 'main:sync', book: 'main', kind: 'data', title: 'Trading 212 sync failed', body: d.sync.error, href: '/portfolio#transactions' });
  if (d.reconcile.length)
    out.push({
      key: 'main:reconcile', book: 'main', kind: 'data',
      title: 'The record doesn’t match Trading 212',
      body: d.reconcile[0] + (d.reconcile.length > 1 ? ` And ${d.reconcile.length - 1} more.` : ''),
      detail: d.reconcile,
      href: '/portfolio#transactions',
    });
  if (d.dataProblems.length)
    out.push({
      key: 'main:prices', book: 'main', kind: 'data',
      title: d.dataProblems.length === 1 ? 'A price is out of date' : `${d.dataProblems.length} prices are out of date`,
      body: `${d.dataProblems.map((p) => p.split(':')[0]).join(', ')}. Values use the last available price${d.dataProblems.some((p) => p.includes('no price available')) ? '; a holding with no price at all is left out of the total' : ''}.`,
      detail: d.dataProblems,
    });
  return out;
}
