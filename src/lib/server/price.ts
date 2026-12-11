import 'server-only';

// Current price.
//
// Provider: Yahoo Finance's chart endpoint, the same source an earlier project used. It is
// free and keyless but UNOFFICIAL and UNLICENSED - Yahoo publishes no terms for it and
// can change or withdraw it without notice. Acceptable for an internal tool that does
// not redistribute prices; replace with a licensed feed before relying on it for
// anything else. Prices are typically delayed ~15 minutes during US trading hours.
//
// Every quote carries the provider's own last-trade timestamp, the exchange and the
// currency, and recent stock splits so per-share figures from filings can be adjusted.

import type { PriceQuote } from '../dataset';
import { fetchWithRetry, ProviderError } from './http';
import { getFx, getSeries } from './market';

const PROVIDER = 'Yahoo Finance chart API (unofficial)';
const NOTE =
  'Free, unofficial and unlicensed source; usually delayed about 15 minutes in market hours. Last-trade time is as reported by the provider.';

const cache = new Map<string, { at: number; quote: PriceQuote }>();
const TTL_MS = 60_000;

/** A quote is stale if its last trade is more than four calendar days old (covers weekends and holidays). */
export function isStale(asOf: string | null, now = Date.now()): string | null {
  if (!asOf) return 'The provider did not report a trade time.';
  const age = now - Date.parse(asOf);
  if (age > 4 * 86_400_000) return `Last trade was ${Math.floor(age / 86_400_000)} days ago.`;
  return null;
}

export async function getQuote(ticker: string): Promise<PriceQuote> {
  const key = ticker.toUpperCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.quote;

  const fetchedAt = new Date().toISOString();
  const base: PriceQuote = {
    price: null,
    currency: null,
    asOf: null,
    provider: PROVIDER,
    providerNote: NOTE,
    exchange: null,
    stale: true,
    staleReason: null,
    fetchedAt,
    error: null,
    splits: [],
  };
  try {
    const symbol = key.replace('.', '-');
    const res = await fetchWithRetry(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5y&events=split`,
      { provider: 'Yahoo Finance', headers: { 'User-Agent': 'Mozilla/5.0' }, retries: 2, timeoutMs: 10_000 },
    );
    if (!res.ok) throw new ProviderError(`Price provider responded ${res.status}`, res.status, 'Yahoo Finance');
    const json = await res.json();
    const r = json?.chart?.result?.[0];
    const meta = r?.meta;
    if (!meta?.regularMarketPrice) throw new ProviderError('Price provider returned no price for this ticker', null, 'Yahoo Finance');
    const asOf = meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : null;
    const splits = Object.values((r?.events?.splits ?? {}) as Record<string, { date: number; numerator: number; denominator: number }>)
      .map((s) => ({ date: new Date(s.date * 1000).toISOString().slice(0, 10), ratio: s.numerator / s.denominator }))
      .sort((a, b) => a.date.localeCompare(b.date));
    const staleReason = isStale(asOf);
    const quote: PriceQuote = {
      ...base,
      price: meta.regularMarketPrice,
      currency: meta.currency ?? null,
      asOf,
      exchange: meta.fullExchangeName ?? meta.exchangeName ?? null,
      stale: !!staleReason,
      staleReason,
      splits,
    };
    cache.set(key, { at: Date.now(), quote });
    return quote;
  } catch (err) {
    // Yahoo refuses most requests from cloud servers. Fall back to the dashboards' price
    // feed (Nasdaq, then CNBC). Stock splits are only available from Yahoo, so none are
    // applied on this path; the flag below says so.
    const s = await getSeries({ ticker: key, nasdaq: 'stocks' }, new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10)).catch(() => null);
    if (s?.last) {
      const asOf = s.lastAt ?? (s.points.at(-1) ? `${s.points.at(-1)!.date}T21:00:00.000Z` : null);
      const staleReason = isStale(asOf);
      const quote: PriceQuote = {
        ...base,
        price: s.last,
        currency: 'USD',
        asOf,
        provider: `${s.source} (Yahoo Finance unavailable)`,
        providerNote: 'Free, unofficial source; usually delayed about 15 minutes in market hours. Stock-split history is not available from this source.',
        stale: !!staleReason,
        staleReason,
      };
      cache.set(key, { at: Date.now(), quote });
      return quote;
    }
    // A failed quote is returned, not thrown: the assessment still works without a
    // price, and every price-dependent figure shows "unavailable" with this reason.
    return { ...base, error: (err as Error).message, staleReason: 'No current price is available.' };
  }
}

/** USD per one unit of the portfolio currency is not needed; we fetch units of currency per USD. */
export async function getFxPerUsd(currency: string): Promise<{ rate: number | null; asOf: string | null; provider: string; error: string | null }> {
  if (currency === 'USD') return { rate: 1, asOf: new Date().toISOString(), provider: 'identity', error: null };
  // European Central Bank reference rates, the same source as the dashboards.
  const fx = await getFx(currency.toUpperCase());
  return { rate: fx.perUsd, asOf: fx.date, provider: fx.source, error: fx.perUsd ? null : 'No rate available.' };
}
