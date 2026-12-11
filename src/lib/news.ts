// News page: headlines from reputable outlets, each checked against what we hold or follow.
// Pure functions; fetching and the AI read live in lib/server/news.ts.

export interface NewsItem {
  id: string;
  title: string;
  summary: string; // the feed's own one- or two-line standfirst, if any
  url: string;
  source: string; // "CNBC", "Financial Times", ...
  date: string; // ISO
}

export type Book = 'Portfolio' | 'Watchlist' | 'Companies';

/** Something we hold or follow, with the words that identify it in a headline. */
export interface Exposure {
  key: string; // ticker, or theme id
  label: string; // "Alphabet", "Gold"
  books: Book[];
  tickers: string[];
  terms: string[]; // a leading "=" makes the term case-sensitive
}

export interface NewsMatch {
  key: string;
  label: string;
  books: Book[];
  tickers: string[];
}

export interface TaggedItem extends NewsItem {
  matches: NewsMatch[];
  macro: boolean; // rates, inflation, oil, tariffs and the like: affects everything we hold
}

/** Names as they appear in headlines. Where a company is not here, its name is used, tidied. */
export const ALIASES: Record<string, string[]> = {
  GOOGL: ['Alphabet', 'Google', 'YouTube', 'Waymo'],
  GOOG: ['Alphabet', 'Google', 'YouTube', 'Waymo'],
  JPM: ['JPMorgan', 'JP Morgan', 'Jamie Dimon'],
  'BRK.B': ['Berkshire Hathaway', 'Berkshire', 'Buffett'],
  MSFT: ['Microsoft', 'Azure'],
  MA: ['Mastercard'],
  V: ['=Visa Inc', 'Visa and Mastercard', 'Mastercard and Visa', 'Visa, Mastercard'],
  NVDA: ['Nvidia', 'Jensen Huang'],
  LLY: ['Eli Lilly', '=Lilly', 'Zepbound', 'Mounjaro'],
  MELI: ['MercadoLibre', 'Mercado Libre'],
  BAESY: ['BAE Systems', '=BAE'],
  CEG: ['Constellation Energy'],
  ETN: ['=Eaton'],
  APH: ['Amphenol'],
  ASML: ['=ASML'],
  SBGSY: ['Schneider Electric'],
  GEV: ['GE Vernova'],
  PWR: ['Quanta Services'],
  AMZN: ['=Amazon', 'AWS'],
  WMT: ['Walmart'],
  RDDT: ['Reddit'],
  HIMS: ['Hims & Hers', '=Hims'],
  COST: ['Costco'],
  GALD: ['Galderma'],
  NET: ['Cloudflare'],
  PL: ['Planet Labs'],
  SOFI: ['=SoFi'],
  META: ['Meta Platforms', '=Meta', 'Facebook', 'Instagram', 'WhatsApp', 'Zuckerberg'],
  INTC: ['=Intel'],
  BABA: ['Alibaba'],
  TSM: ['TSMC', 'Taiwan Semiconductor'],
  AAPL: ['=Apple'],
};

/** Funds are matched by what they hold rather than by name. */
export const FUND_THEMES: Record<string, { label: string; terms: string[] }> = {
  GLD: { label: 'Gold', terms: ['gold price', 'gold prices', 'price of gold', 'bullion', '=Gold'] },
  COPX: { label: 'Copper', terms: ['copper'] },
  URNM: { label: 'Uranium', terms: ['uranium'] },
  HACK: { label: 'Cybersecurity', terms: ['cybersecurity', 'cyberattack', 'cyber attack', 'ransomware'] },
  QTUM: { label: 'Quantum computing', terms: ['quantum computing', 'quantum computer', 'quantum chip'] },
  EMXC: { label: 'Emerging markets', terms: ['emerging markets', 'emerging-market', 'emerging market'] },
  VT: { label: 'Global equities', terms: [] },
};

/** Themes that touch several positions at once. */
export const THEMES: { key: string; label: string; terms: string[]; tickers: string[] }[] = [
  { key: 'theme:ai-infra', label: 'AI infrastructure', terms: ['data center', 'data centers', 'data centre', 'data centres', 'AI chip', 'AI chips', 'hyperscaler', 'AI infrastructure', 'AI spending', 'AI capex'], tickers: ['NVDA', 'ETN', 'APH', 'ASML', 'CEG', 'GEV', 'PWR', 'SBGSY'] },
  { key: 'theme:defence', label: 'Defence', terms: ['defense spending', 'defence spending', '=NATO', 'military spending', 'defense budget', 'defence budget'], tickers: ['BAESY'] },
  { key: 'theme:obesity', label: 'Obesity drugs', terms: ['GLP-1', 'weight-loss drug', 'weight loss drug', 'obesity drug', 'Ozempic', 'Wegovy'], tickers: ['LLY', 'HIMS'] },
];

const MACRO = [
  '=Fed', 'Federal Reserve', 'FOMC', 'interest rate', 'interest rates', 'rate cut', 'rate cuts', 'rate hike', 'inflation', '=CPI', 'tariff', 'tariffs',
  'recession', 'jobs report', 'payrolls', 'Treasury yield', 'Treasury yields', 'bond yields', 'oil price', 'oil prices', 'crude', '=OPEC', 'S&P 500', 'Wall Street',
  'stock market', 'dollar', 'Strait of Hormuz', 'Bank of England', '=ECB',
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One regex for a list of terms, on word boundaries; terms with "=" match case exactly. */
export function termsRegex(terms: string[]): { ci: RegExp | null; cs: RegExp | null } {
  const ci = terms.filter((t) => !t.startsWith('=')).map(esc);
  const cs = terms.filter((t) => t.startsWith('=')).map((t) => esc(t.slice(1)));
  const mk = (list: string[], flags: string) => (list.length ? new RegExp(`(?<![\\w-])(?:${list.join('|')})(?![\\w-])`, flags) : null);
  return { ci: mk(ci, 'i'), cs: mk(cs, '') };
}

const hit = (r: { ci: RegExp | null; cs: RegExp | null }, text: string) => !!(r.ci?.test(text) || r.cs?.test(text));

const SUFFIX = /\b(Inc\.?|Incorporated|Corp\.?|Corporation|Holdings?|plc|PLC|Ltd\.?|Limited|N\.?V\.?|S\.?A\.?|Co\.?|Company|Group|Platforms|Technologies|Services|Class [AB])\b|\(.*?\)|[.,]/g;

/** The words that identify a company in a headline. */
export function termsFor(ticker: string, name: string): string[] {
  if (ALIASES[ticker]) return ALIASES[ticker];
  const tidy = name.replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
  return tidy.length >= 4 && !/^(the|first|global|american|united|general|national)$/i.test(tidy) ? [tidy] : [];
}

export function tagItems(items: NewsItem[], exposures: Exposure[]): TaggedItem[] {
  const compiled = exposures.map((e) => ({ e, r: termsRegex(e.terms) })).filter((x) => x.r.ci || x.r.cs);
  const macro = termsRegex(MACRO);
  return items.map((it) => {
    const text = `${it.title}\n${it.summary}`;
    const found = compiled.filter((x) => hit(x.r, text)).map(({ e }) => e);
    // A theme adds nothing when every position in it is already named.
    const named = new Set(found.filter((e) => !e.key.startsWith('theme:')).flatMap((e) => e.tickers));
    const matches = found
      .filter((e) => !e.key.startsWith('theme:') || e.tickers.some((t) => !named.has(t)))
      .map((e) => ({ key: e.key, label: e.label, books: e.books, tickers: e.tickers }));
    return { ...it, matches, macro: hit(macro, text) };
  });
}

/** Same story from two feeds (or twice in one): keep the first. */
export function dedupe(items: NewsItem[]): NewsItem[] {
  const seen = new Set<string>();
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  return items.filter((it) => {
    const keys = [it.url.split('?')[0], norm(it.title)];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}

export const stripHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/\s+/g, ' ')
    .trim();
