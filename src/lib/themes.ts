// Investment themes a company belongs to, for filtering. Built from the same lists the
// news tagging uses, plus a few groupings people ask for by name.

import { FUND_THEMES, THEMES } from './news';

const EXTRA: { label: string; tickers: string[] }[] = [
  { label: 'Mag 7', tickers: ['AAPL', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'META', 'NVDA', 'TSLA'] },
  { label: 'Payments', tickers: ['MA', 'V', 'PYPL', 'AXP', 'SOFI', 'MELI'] },
];

const ALL: { label: string; tickers: string[] }[] = [
  ...EXTRA,
  ...THEMES.map((t) => ({ label: t.label, tickers: t.tickers })),
  ...Object.entries(FUND_THEMES).filter(([, f]) => f.terms.length).map(([ticker, f]) => ({ label: f.label, tickers: [ticker] })),
];

export function themesOf(ticker: string): string[] {
  return [...new Set(ALL.filter((t) => t.tickers.includes(ticker)).map((t) => t.label))];
}
