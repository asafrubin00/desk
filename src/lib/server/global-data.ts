import 'server-only';

// Fills the gaps our US sources leave: analyst consensus, sector, beta, forecasts and
// results dates for any listing TradingView covers (Hong Kong, Johannesburg, Lima...),
// and a second source for US names. Cached for six hours.

import { cacheGet, cacheSet } from './db';
import { getFx } from './market';
import { tvFundamentals, type TvFundamentals } from './tradingview';

const usdPerUnit = async (ccy: string) => {
  if (ccy === 'USD') return 1;
  const fx = await getFx(ccy).catch(() => null);
  return fx?.perUsd ? 1 / fx.perUsd : null;
};

export async function globalData(ticker: string): Promise<TvFundamentals | null> {
  const key = `tvf:v2:${ticker}`;
  const hit = await cacheGet<TvFundamentals | null>(key, 6 * 3_600_000).catch(() => null);
  if (hit?.fresh) return hit.value;
  const v = await tvFundamentals(ticker, usdPerUnit).catch(() => undefined);
  if (v === undefined) return hit?.value ?? null;
  await cacheSet(key, v).catch(() => {});
  return v;
}

export async function globalDataMany(tickers: string[]): Promise<Record<string, TvFundamentals | null>> {
  const out: Record<string, TvFundamentals | null> = {};
  await Promise.all(tickers.map(async (t) => (out[t] = await globalData(t))));
  return out;
}
