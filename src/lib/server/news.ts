import 'server-only';

// News page: headlines from the outlets' own public RSS feeds (headline, standfirst and
// link only; articles are never fetched), tagged against what we hold or follow, and an
// on-request AI read of what a headline means for our books.

import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { aiClient } from './demo';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import {
  dedupe, FUND_THEMES, stripHtml, tagItems, termsFor, termsRegex, THEMES,
  type Book, type Exposure, type NewsItem, type TaggedItem,
} from '../news';
import { AI_MODEL, aiConfigured } from './ai';
import { bookDashboard, holdingMeta, listEntries } from './books';
import { listWatchlists } from './companies';
import { audit, cacheGet, cacheSet, q } from './db';
import { fetchWithRetry } from './http';
import type { User } from './session';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const MINUTE = 60_000;
const WINDOW_HOURS = 72;

export const FEEDS: { id: string; source: string; url: string }[] = [
  { id: 'cnbc-top', source: 'CNBC', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114' },
  { id: 'cnbc-business', source: 'CNBC', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147' },
  { id: 'cnbc-finance', source: 'CNBC', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664' },
  { id: 'wsj-markets', source: 'Wall Street Journal', url: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain' },
  { id: 'wsj-business', source: 'Wall Street Journal', url: 'https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness' },
  { id: 'ft-markets', source: 'Financial Times', url: 'https://www.ft.com/markets?format=rss' },
  { id: 'ft-companies', source: 'Financial Times', url: 'https://www.ft.com/companies?format=rss' },
  { id: 'bbc-business', source: 'BBC', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
  { id: 'mw-top', source: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
];

// Nasdaq.com carries company news from many publishers; only these newswires are used.
const NASDAQ_WIRES = /^(RTTNews|MT Newswires|Reuters|Associated Press|Dow Jones)/i;

const idOf = (url: string) => createHash('sha1').update(url.split('?')[0]).digest('hex').slice(0, 16);

const xml = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;(amp;)?/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").trim();

export function parseFeed(body: string, source: string): (NewsItem & { creator: string })[] {
  const out: (NewsItem & { creator: string })[] = [];
  for (const m of body.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const tag = (t: string) => {
      const v = m[1].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1];
      return v ? xml(v) : '';
    };
    const title = stripHtml(tag('title'));
    const url = tag('link');
    const d = new Date(tag('pubDate'));
    if (!title || !/^https:\/\//.test(url) || isNaN(+d)) continue;
    const summary = stripHtml(tag('description')).slice(0, 320);
    out.push({ id: idOf(url), title, summary: summary === title ? '' : summary, url, source, date: d.toISOString(), creator: tag('dc:creator') });
  }
  return out;
}

async function fetchFeed(url: string, source: string, key: string, maxAgeMs: number) {
  const cached = await cacheGet<(NewsItem & { creator: string })[]>(key, maxAgeMs).catch(() => null);
  if (cached?.fresh) return cached.value;
  try {
    const res = await fetchWithRetry(url, { provider: source, headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml' }, retries: 1, timeoutMs: 8_000 });
    if (!res.ok) throw new Error(`${source} responded ${res.status}`);
    const items = parseFeed(await res.text(), source);
    await cacheSet(key, items).catch(() => {});
    return items;
  } catch {
    return cached?.value ?? [];
  }
}

/** Everything we hold or follow, with the words that identify each in a headline. */
export async function exposures(): Promise<Exposure[]> {
  const by = new Map<string, { name: string; books: Set<Book> }>();
  const add = (ticker: string, name: string, book: Book) => {
    const t = ticker.toUpperCase();
    const e = by.get(t) ?? { name, books: new Set<Book>() };
    e.books.add(book);
    by.set(t, e);
  };
  const entries = await listEntries().catch(() => []);
  const qty = new Map<string, number>();
  for (const e of entries) if (e.ticker && (e.kind === 'buy' || e.kind === 'sell')) qty.set(e.ticker, (qty.get(e.ticker) ?? 0) + (e.kind === 'buy' ? 1 : -1) * (e.qty ?? 0));
  const held = [...qty].filter(([, n]) => n > 1e-9).map(([t]) => t);
  const meta = await holdingMeta(held).catch(() => ({}) as Record<string, { name: string }>);
  for (const t of held) add(t, meta[t]?.name ?? t, 'Portfolio');
  const [companies, lists] = await Promise.all([
    q<{ ticker: string; name: string }>('SELECT ticker, name FROM companies').catch(() => []),
    listWatchlists().catch(() => []),
  ]);
  const names = new Map(companies.map((c) => [c.ticker.toUpperCase(), c.name]));
  for (const c of companies) add(c.ticker, c.name, 'Companies');
  for (const t of new Set(lists.flatMap((l) => l.tickers))) {
    const name = by.get(t)?.name ?? names.get(t);
    if (name) add(t, name, 'Watchlist');
  }
  const out: Exposure[] = [];
  for (const [ticker, e] of by) {
    const books = [...e.books];
    const fund = FUND_THEMES[ticker];
    if (fund) out.push({ key: ticker, label: `${fund.label} (${ticker})`, books, tickers: [ticker], terms: fund.terms });
    else out.push({ key: ticker, label: e.name, books, tickers: [ticker], terms: termsFor(ticker, e.name) });
  }
  for (const th of THEMES) {
    const held = th.tickers.filter((t) => by.has(t));
    if (!held.length) continue;
    const books = [...new Set(held.flatMap((t) => [...by.get(t)!.books]))];
    out.push({ key: th.key, label: th.label, books, tickers: held, terms: th.terms });
  }
  return out;
}

export interface NewsFeed {
  asOf: string;
  items: (TaggedItem & { analysed: boolean })[];
  sources: string[];
}

let building: Promise<TaggedItem[]> | null = null;

/** Fetches every feed and tags the result; saved as the current list. */
function buildFeed(): Promise<TaggedItem[]> {
  building ??= (async () => {
    const exp = await exposures();
    // Company news from newswires on Nasdaq.com, for what the books hold; kept only when the
    // headline names the company.
    const held = exp.filter((e) => /^[A-Z.]+$/.test(e.key) && e.books.includes('Portfolio') && !FUND_THEMES[e.key]);
    const wireJobs = held.map((e) => async () => {
      const items = await fetchFeed(`https://www.nasdaq.com/feed/rssoutbound?symbol=${encodeURIComponent(e.key)}`, 'Nasdaq', `news:wire:v1:${e.key}`, 30 * MINUTE);
      const r = termsRegex(e.terms);
      return items.filter((it) => NASDAQ_WIRES.test(it.creator) && (r.ci?.test(it.title) || r.cs?.test(it.title))).map((it) => ({ ...it, source: it.creator.trim() }));
    });
    const wires: NewsItem[] = [];
    // The latest 25 from each feed, so one busy outlet doesn't crowd out the rest.
    const general = FEEDS.map((f) => fetchFeed(f.url, f.source, `news:feed:v1:${f.id}`, 10 * MINUTE).then((items) => [...items].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25)));
    for (let i = 0; i < wireJobs.length; i += 8) wires.push(...(await Promise.all(wireJobs.slice(i, i + 8).map((j) => j()))).flat());
    const since = Date.now() - WINDOW_HOURS * 3_600_000;
    const all = dedupe(
      [...(await Promise.all(general)).flat(), ...wires]
        .filter((it) => Date.parse(it.date) >= since && Date.parse(it.date) <= Date.now() + 10 * MINUTE)
        .sort((a, b) => b.date.localeCompare(a.date))
        .map(({ id, title, summary, url, source, date }) => ({ id, title, summary, url, source, date })),
    ).slice(0, 200);
    const tagged = tagItems(all, exp);
    await cacheSet(LIST_KEY, tagged).catch(() => {});
    return tagged;
  })().finally(() => {
    building = null;
  });
  return building;
}

const LIST_KEY = 'news:list:v1';

/**
 * Headlines from the last three days, newest first, tagged. The list is rebuilt at most
 * every 10 minutes; a stale list is shown at once and rebuilt after the response, so a
 * reader never waits on the feeds unless there is no list at all.
 */
export async function newsFeed(): Promise<NewsFeed> {
  const hit = await cacheGet<TaggedItem[]>(LIST_KEY, 10 * MINUTE).catch(() => null);
  let items: TaggedItem[];
  let asOf: string;
  if (hit) {
    items = hit.value;
    asOf = hit.fetchedAt;
    if (!hit.fresh) after(() => buildFeed().then(() => undefined).catch(() => undefined));
  } else {
    items = await buildFeed();
    asOf = new Date().toISOString();
  }
  const done = new Set(
    (await q<{ key: string }>('SELECT key FROM cache WHERE key = ANY($1)', [items.map((t) => `ai:news:v1:${t.id}`)]).catch(() => [])).map((r) => r.key),
  );
  const since = Date.now() - WINDOW_HOURS * 3_600_000;
  return {
    asOf,
    items: items.filter((t) => Date.parse(t.date) >= since).map((t) => ({ ...t, analysed: done.has(`ai:news:v1:${t.id}`) })),
    sources: [...new Set(FEEDS.map((f) => f.source))],
  };
}

// ---- AI read ----

export interface NewsAnalysis {
  verdict: 'positive' | 'negative' | 'mixed' | 'no material impact' | 'unclear';
  lines: string[];
  positions: { ticker: string; name: string; effect: 'positive' | 'negative' | 'mixed' | 'none' | 'unclear' }[];
  model: string;
  generatedAt: string;
}

const Output = z.object({
  verdict: z.enum(['positive', 'negative', 'mixed', 'no material impact', 'unclear']).describe('Overall effect on our books.'),
  lines: z.array(z.string()).describe('Three to five short sentences, plain English.'),
  positions: z
    .array(z.object({ ticker: z.string(), effect: z.enum(['positive', 'negative', 'mixed', 'none', 'unclear']) }))
    .describe('Our positions this headline plausibly affects, if any. Only tickers from the list given.'),
});

const SYSTEM = `You help a private investor read the news against their own portfolio.

You are given one news headline with the outlet's one- or two-line standfirst, and the investor's positions.
You do NOT have the article. Work only from the headline, the standfirst and the position data given.

Write three to five short sentences in plain English:
- Which of our positions this touches, if any, and how big they are (use the weights given; never invent figures).
- The likely direction of the effect and roughly how much it matters for the books, given the position sizes.
- If a written sell trigger or "watch" item for a position bears on this, say so and quote the gist.
- If the headline does not plausibly matter to our books, say so plainly in one or two sentences and set the verdict to "no material impact".
- If the headline is too thin to judge, say what you would need to know and set the verdict to "unclear".

Rules: no facts beyond the headline, standfirst and position data. No price targets or predictions of share prices.
No recommendations to buy or sell; you can point to the investor's own written triggers.
Do not use em dashes. No headings, no bullet characters, no filler.`;

export async function context(tickers: string[]): Promise<string> {
  const d = await bookDashboard();
  const total = d.summary.value;
  const want = new Set(tickers);
  const fmtPct = (n: number | null) => (n === null ? 'n/a' : `${(n * 100).toFixed(1)}%`);
  const all = d.holdings.map((h) => `${h.ticker} ${h.name} (${h.bucket === 'core' ? 'Core' : 'Opportunistic'}, ${fmtPct(h.weight)} of the portfolio)`).join('; ');
  const detail = d.holdings
    .filter((h) => want.has(h.ticker))
    .map((h) => [
      `${h.ticker} ${h.name}: ${fmtPct(h.weight)} of the portfolio${h.target ? ` (target ${fmtPct(h.target)})` : ''}, ${h.bucket === 'core' ? 'Core (buy and hold)' : 'Opportunistic'} bucket.`,
      h.why ? `Why I own it: ${h.why}` : '',
      h.trigger ? `Sell trigger: ${h.trigger}` : '',
      h.watch ? `Watch: ${h.watch}` : '',
    ].filter(Boolean).join(' '))
    .join('\n');
  return [
    `Portfolio, about ${d.currency} ${Math.round(total / 1000)}k, self-managed, benchmark S&P 500. Cash ${fmtPct(d.cashShare)}. Holdings: ${all || 'none'}.`,
    detail ? `Detail on positions named in or linked to the headline:\n${detail}` : '',
  ].filter(Boolean).join('\n\n');
}

export async function analyseNews(id: string, user: User): Promise<NewsAnalysis> {
  const key = `ai:news:v1:${id}`;
  const cached = await cacheGet<NewsAnalysis>(key, Number.MAX_SAFE_INTEGER).catch(() => null);
  if (cached) return cached.value;
  if (!aiConfigured()) throw new Error('The AI service is not configured on this server.');
  const list = (await cacheGet<TaggedItem[]>(LIST_KEY, Number.MAX_SAFE_INTEGER))?.value ?? [];
  const item = list.find((x) => x.id === id);
  if (!item) throw new Error('That headline is no longer in the feed. Refresh the page.');
  const tickers = [...new Set(item.matches.flatMap((m) => m.tickers))];
  const ctx = await context(tickers);
  const tagged = item.matches.length ? `Matched to our positions by name or theme: ${item.matches.map((m) => `${m.label} [${m.tickers.join(', ')}] in ${m.books.join(', ')}`).join('; ')}.` : 'Not matched to a specific position; it may still matter through the wider market.';
  const client = await aiClient();
  const response = await client.messages.parse({
    model: AI_MODEL,
    max_tokens: 2000,
    system: SYSTEM,
    output_config: { effort: 'low', format: zodOutputFormat(Output) },
    messages: [
      {
        role: 'user',
        content: `Headline (${item.source}, ${item.date}): ${item.title}\nStandfirst: ${item.summary || '(none)'}\n${tagged}\n\nOur positions:\n${ctx}\n\nWhat does this headline mean for our books?`,
      },
    ],
  });
  const out = response.parsed_output;
  if (!out || response.stop_reason === 'refusal') throw new Error('The analysis could not be written for this headline.');
  const nameOf = new Map<string, string>((await bookDashboard()).holdings.map((h) => [h.ticker, h.name] as [string, string]));
  const result: NewsAnalysis = {
    verdict: out.verdict,
    lines: out.lines.map((l) => l.replace(/\s*[—–]\s*/g, ', ').trim()).filter(Boolean).slice(0, 5),
    positions: out.positions.filter((p) => nameOf.has(p.ticker.toUpperCase())).map((p) => ({ ticker: p.ticker.toUpperCase(), name: nameOf.get(p.ticker.toUpperCase())!, effect: p.effect })),
    model: AI_MODEL,
    generatedAt: new Date().toISOString(),
  };
  await cacheSet(key, result);
  await audit(user.email, 'ai.news', null, { id, title: item.title }).catch(() => {});
  return result;
}
