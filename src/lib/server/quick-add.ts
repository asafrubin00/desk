import 'server-only';

// Quick add to watchlist, for the phone: search companies (including from a pasted headline
// or link), list watchlists with their tags, and add one company to one list.

import { aiClient } from './demo';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { canonTicker } from '../ticker';
import { AI_MODEL, aiConfigured } from './ai';
import { listFollows } from './watchlist-follow';
import { addWatchlistTag, createWatchlist, listWatchlists, setItemTags, setWatchlistMember } from './companies';
import { audit } from './db';
import { getPrefs, setPref } from './prefs';
import { searchSymbols, type SymbolMatch } from './symbols';

export interface QuickMatch extends SymbolMatch {
  /** Watchlists it's already on. */
  on: string[];
}

const Names = z.object({ companies: z.array(z.string()).max(4) });

/** Company names or tickers mentioned in a headline, a sentence or a link; empty if none. */
async function namesIn(text: string): Promise<string[]> {
  if (!aiConfigured()) return [];
  try {
    const client = await aiClient();
    const r = await client.messages.parse({
      model: AI_MODEL,
      max_tokens: 300,
      output_config: { effort: 'low', format: zodOutputFormat(Names) },
      system: 'List the listed companies (or stock tickers) this text is about, most important first, as names a stock search would find. Only companies actually named or clearly identified. At most four. Empty list if none.',
      messages: [{ role: 'user', content: text.slice(0, 2000) }],
    });
    return (r.parsed_output?.companies ?? []).map((c) => c.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

const STOP = new Set('the a an and or of to in on for with by at from as is are was were be after before over under into amid about its it this that these those new says said shares stock stocks surge surges jumps falls rises soars slumps plunges deal deals signs inc corp ltd plc co company group holdings news content article www com co uk https http html amp us uk eu ai why how what who when where will could should can may might here there startup startups giant giants rival rivals market markets'.split(' '));

/** Without AI: likely company names from a headline (runs of capitalised words) or a link (words in its path). */
export function guessNames(text: string): string[] {
  const isUrl = /^https?:\/\//i.test(text);
  const out: string[] = [];
  if (isUrl) {
    let path = text;
    try {
      path = decodeURIComponent(new URL(text).pathname);
    } catch {}
    const words = path
      .split(/[/\-_.?=&+]+/)
      .map((w) => w.toLowerCase())
      .filter((w) => w.length > 1 && !/\d/.test(w) && !STOP.has(w));
    out.push(...words);
    for (let i = 0; i + 1 < words.length; i++) out.push(`${words[i]} ${words[i + 1]}`);
  } else {
    for (const m of text.matchAll(/\b([A-Z][\w&'.-]*(?:\s+(?:[A-Z][\w&'.-]*|&|of))*)/g)) {
      const phrase = m[1].split(/\s+/).filter((w, i, a) => !(i === 0 && STOP.has(w.toLowerCase()) && a.length > 1)).join(' ');
      if (phrase && !STOP.has(phrase.toLowerCase())) out.push(phrase);
    }
    for (const m of text.matchAll(/\b[A-Z]{2,5}\b/g)) out.push(m[0]);
  }
  return [...new Set(out)].slice(0, 6);
}

/** A short query searches directly; a headline or link is read for company names first. */
export async function quickSearch(raw: string): Promise<{ query: string; results: QuickMatch[] }> {
  const text = raw.trim();
  let query = text;
  let terms = [text];
  const long = /^https?:\/\//i.test(text) || text.split(/\s+/).length > 4 || text.length > 40;
  if (long) {
    const readable = /^https?:\/\//i.test(text) ? decodeURIComponent(text).replace(/^https?:\/\/(www\.)?/i, '').replace(/[/_\-.?=&+]+/g, ' ') : text;
    const names = await namesIn(readable);
    terms = names.length ? names : guessNames(text);
    query = terms.join(', ');
  }
  const seen = new Set<string>();
  const seenName = new Set<string>();
  const results: SymbolMatch[] = [];
  const found: string[] = [];
  for (const t of terms) {
    if (results.length >= 8) break;
    // One listing per company (the first, which search ranks as the main one).
    const raw = await searchSymbols(t.slice(0, 60)).catch(() => []);
    const hits = raw.filter((m, i) => raw.findIndex((x) => x.name.toLowerCase() === m.name.toLowerCase()) === i).slice(0, terms.length > 1 ? 2 : 8);
    if (!hits.length) continue;
    // In a long text, only take words that look like a company: the search's top hit should contain the word.
    if (long && !hits[0].name.toLowerCase().includes(t.toLowerCase().split(' ')[0])) continue;
    found.push(t);
    for (const m of hits) {
      if (seen.has(m.ticker) || seenName.has(m.name.toLowerCase())) continue;
      seen.add(m.ticker);
      seenName.add(m.name.toLowerCase());
      results.push(m);
    }
  }
  if (long && found.length) query = found.join(', ');
  const lists = await listWatchlists();
  return {
    query,
    results: results.slice(0, 8).map((m) => ({ ...m, on: lists.filter((w) => w.tickers.includes(canonTicker(m.ticker))).map((w) => w.name) })),
  };
}

export async function quickLists(email: string) {
  const [all, prefs, follows] = await Promise.all([listWatchlists(), getPrefs(email, 'quick:'), listFollows()]);
  // A followed list is a copy of another Desk's list: add to that one instead.
  const lists = all.filter((w) => !follows.some((f) => f.watchlistId === w.id));
  const last = typeof prefs['quick:last'] === 'string' ? (prefs['quick:last'] as string) : null;
  const out = lists.map((w) => ({ id: w.id, name: w.name, count: w.tickers.length, tags: w.tagDefs.map((d) => d.name) }));
  // The list used last comes first.
  out.sort((a, b) => (a.id === last ? -1 : b.id === last ? 1 : 0));
  return { lists: out, last };
}

/** Adds one company to an existing list (watchlistId) or to a new one by name (newList; an existing list with that name is reused). */
export async function quickAdd(
  email: string,
  input: { ticker: string; watchlistId?: string | null; newList?: string | null; tag?: string | null },
): Promise<{ message: string; added: boolean; watchlistId: string }> {
  const user = { email, name: email.split('@')[0] };
  const follows = await listFollows();
  const followed = (id: string) => follows.some((f) => f.watchlistId === id);
  const all = await listWatchlists();
  const lists = all.filter((w) => !followed(w.id));
  const newName = input.newList?.trim().slice(0, 60);
  // A second list with a followed list's name would be easy to confuse with it.
  if (newName && all.some((w) => followed(w.id) && w.name.toLowerCase() === newName.toLowerCase()) && !lists.some((w) => w.name.toLowerCase() === newName.toLowerCase()))
    throw new Error(`“${newName}” follows another Desk’s list, so add to that one, or choose another name.`);
  let list = newName ? lists.find((w) => w.name.toLowerCase() === newName.toLowerCase()) : lists.find((w) => w.id === input.watchlistId);
  let created = false;
  if (!list && newName) {
    const id = await createWatchlist(newName, user);
    list = (await listWatchlists()).find((w) => w.id === id);
    created = true;
  }
  if (!list) throw new Error('That watchlist no longer exists.');
  const ticker = canonTicker(input.ticker);
  const added = await setWatchlistMember(list.id, ticker, true, user);
  let tagged = '';
  const tag = input.tag?.trim().slice(0, 30);
  if (tag) {
    if (!list.tagDefs.some((d) => d.name === tag)) await addWatchlistTag(list.id, tag, (list.tagDefs.length % 8) + 1, user);
    const now = list.tags[ticker] ?? [];
    if (!now.includes(tag)) await setItemTags(list.id, ticker, [...now, tag]);
    tagged = `, tagged “${tag}”`;
  }
  await setPref(email, 'quick:last', list.id);
  await audit(email, 'watchlist.quickadd', null, { ticker, watchlist: list.name, tag: tag ?? null, created });
  const message = created ? `Created ${list.name} and added ${ticker}${tagged}.` : added ? `Added ${ticker} to ${list.name}${tagged}.` : `${ticker} was already on ${list.name}${tagged}.`;
  return { added, message, watchlistId: list.id };
}
