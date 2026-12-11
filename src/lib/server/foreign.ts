// Foreign filers (Form 20-F / 40-F) and companies that report in another currency.
//
// Two things stop their figures lining up with a US share price:
//  1. Currency. Statements are in EUR, DKK, TWD and so on. Every monetary fact is
//     converted to USD at one current rate, so growth rates and ratios are unchanged.
//  2. Depositary receipts. One US-listed share can stand for several ordinary shares
//     (TSMC: 5) or a fraction of one. Share counts are restated in US shares and
//     per-share figures per US share.
// Both are applied to the raw facts before anything else reads them, so the rest of
// the pipeline is unchanged. Pure functions; the rate and ratio are worked out by the caller.

import type { CompanyFacts, RawFact } from './xbrl';
import { TAGS } from './xbrl';

const MONEY_CHAINS = [...TAGS.revenue, ...TAGS.netIncome, ...TAGS.ocf];

/**
 * The currency the company reports in: the unit of its most recent annual revenue,
 * net income or operating cash flow. A one-year convenience translation (TSMC adds a
 * USD column for the latest year only) does not count.
 */
export function reportingCurrencyOf(facts: CompanyFacts): string | null {
  const count = new Map<string, { n: number; latest: string }>();
  for (const tag of MONEY_CHAINS) {
    for (const ns of Object.keys(facts.facts)) {
      for (const [unit, arr] of Object.entries(facts.facts[ns]?.[tag]?.units ?? {})) {
        if (!/^[A-Z]{3}$/.test(unit)) continue;
        const annual = arr.filter((f) => /^(10-K|20-F|40-F|Annual report)/.test(f.form) && f.start && Date.parse(f.end) - Date.parse(f.start) > 300 * 86_400_000);
        if (!annual.length) continue;
        const latest = annual.reduce((m, f) => (f.end > m ? f.end : m), '');
        const c = count.get(unit) ?? { n: 0, latest: '' };
        count.set(unit, { n: c.n + annual.length, latest: latest > c.latest ? latest : c.latest });
      }
    }
  }
  if (!count.size) return null;
  // Latest year first; among currencies covering it, the one with the longer history.
  const ranked = [...count].sort((a, b) => b[1].latest.localeCompare(a[1].latest) || b[1].n - a[1].n);
  const [top, second] = ranked;
  // A convenience translation covers the same latest year but far fewer facts.
  if (second && second[1].latest === top[1].latest && second[1].n > top[1].n * 2) return second[0];
  return top[0];
}

/**
 * The rate in the filing itself, where it also gives a USD convenience translation for a
 * year: reported-currency value ÷ USD value for the same fact and period.
 */
export function filingRate(facts: CompanyFacts, currency: string): { perUsd: number; asOf: string } | null {
  for (const tag of MONEY_CHAINS) {
    for (const ns of Object.keys(facts.facts)) {
      const u = facts.facts[ns]?.[tag]?.units;
      if (!u?.[currency] || !u.USD) continue;
      const usd = [...u.USD].sort((a, b) => b.end.localeCompare(a.end));
      for (const x of usd) {
        const y = u[currency].find((f) => f.end === x.end && f.start === x.start && f.val && x.val);
        if (y) return { perUsd: y.val / x.val, asOf: x.end };
      }
    }
  }
  return null;
}

/**
 * Restates facts in USD and per US share. Facts in `currency` are converted at `perUsd`
 * (units of currency per USD) and keep only one currency per line so a partial USD
 * translation is not mixed in. `adsRatio` is ordinary shares per US share.
 */
export function restateFacts(facts: CompanyFacts, currency: string, perUsd: number, adsRatio: number): CompanyFacts {
  const out: CompanyFacts = { ...facts, facts: {} };
  const conv = (v: number) => v / perUsd;
  for (const [ns, tags] of Object.entries(facts.facts)) {
    out.facts[ns] = {};
    for (const [tag, body] of Object.entries(tags)) {
      const units: Record<string, RawFact[]> = {};
      for (const [unit, arr] of Object.entries(body.units)) {
        if (currency !== 'USD' && (unit === 'USD' || unit === 'USD/shares')) continue; // partial translation: dropped
        if (unit === currency) units.USD = arr.map((f) => ({ ...f, val: conv(f.val) }));
        else if (unit === `${currency}/shares`) units['USD/shares'] = arr.map((f) => ({ ...f, val: conv(f.val) * adsRatio }));
        else if (unit === 'shares') units.shares = arr.map((f) => ({ ...f, val: f.val / adsRatio }));
        else if (/^[A-Z]{3}(\/shares)?$/.test(unit)) continue; // a third currency: not converted
        else units[unit] = arr;
      }
      out.facts[ns][tag] = { ...body, units };
    }
  }
  return out;
}

const RATIOS = [0.1, 0.2, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 50, 100];

/**
 * Ordinary shares per US share, worked out from the market value: ordinary shares ×
 * US price ÷ market capitalisation, snapped to a usual depositary ratio. Null when the
 * figures do not point clearly to one.
 */
export function impliedAdsRatio(ordinaryShares: number, usPrice: number, marketCapUsd: number): number | null {
  if (!(ordinaryShares > 0 && usPrice > 0 && marketCapUsd > 0)) return null;
  const raw = (ordinaryShares * usPrice) / marketCapUsd;
  const best = RATIOS.reduce((b, r) => (Math.abs(Math.log(raw / r)) < Math.abs(Math.log(raw / b)) ? r : b), 1);
  return Math.abs(Math.log(raw / best)) < Math.log(1.12) ? best : null;
}
