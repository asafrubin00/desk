import 'server-only';

// Who owns a company and who runs it.
//
// Ownership and insider trades: Nasdaq.com (from 13F and Form 4 filings), free and keyless,
// US listings only. Leadership: read by the AI from the latest 10-K's executive officers
// section and its signatures page (every director signs the 10-K), with each name checked
// against the filing text. Cached: ownership for 12 hours, leadership per filing.

import { aiClient } from './demo';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Dataset } from '../dataset';
import { latestHoldings, parseTrades, sameName, usDate, type Holder, type Leadership, type Ownership } from '../people';
import { AI_MODEL, aiConfigured } from './ai';
import { cacheGet, cacheSet } from './db';
import { fetchWithRetry } from './http';
import { filingText } from './sec';

const H = { 'User-Agent': 'Mozilla/5.0 (Macintosh) Chrome/124', Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };
const num = (s: unknown) => {
  if (typeof s !== 'string') return null;
  const n = Number(s.replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

async function nasdaq(path: string) {
  const res = await fetchWithRetry(`https://api.nasdaq.com/api/${path}`, { provider: 'Nasdaq', headers: H, retries: 1, timeoutMs: 15_000 });
  return (await res.json().catch(() => null))?.data ?? null;
}

export async function ownership(ticker: string): Promise<Ownership> {
  const key = `own:v1:${ticker}`;
  const hit = await cacheGet<Ownership>(key, 12 * 3_600_000);
  if (hit?.fresh) return hit.value;
  const t = encodeURIComponent(ticker);
  const [inst, ins] = await Promise.all([
    nasdaq(`company/${t}/institutional-holdings?limit=12&type=TOTAL&sortColumn=marketValue&sortOrder=DESC`).catch(() => null),
    nasdaq(`company/${t}/insider-trades?limit=300&type=ALL&sortColumn=lastDate&sortOrder=DESC`).catch(() => null),
  ]);
  if (!inst && !ins) {
    if (hit) return hit.value;
    return { asOf: null, sharesOutstanding: null, institutionsPct: null, insidersPct: null, institutionCount: null, activity: null, top: [], trades: [], error: 'Nasdaq.com did not answer. Try again later.' };
  }
  const sum = inst?.ownershipSummary ?? {};
  const outstanding = num(sum.ShareoutstandingTotal?.value) !== null ? num(sum.ShareoutstandingTotal?.value)! * 1e6 : null;
  const instPct = num(sum.SharesOutstandingPCT?.value);
  const rowsOf = (t: { rows?: Record<string, string>[] } | undefined) => t?.rows ?? [];
  const active = Object.fromEntries(rowsOf(inst?.activePositions).map((r) => [r.positions, num(r.holders)]));
  const newSold = Object.fromEntries(rowsOf(inst?.newSoldOutPositions).map((r) => [r.positions, num(r.holders)]));
  const pctOf = (shares: number) => (outstanding ? shares / outstanding : null);

  const institutions: Holder[] = rowsOf(inst?.holdingsTransactions?.table)
    .map((r): Holder | null => {
      const shares = num(r.sharesHeld);
      return shares ? { name: r.ownerName, kind: 'institution', shares, pct: pctOf(shares), change: num(r.sharesChange), date: usDate(r.date) } : null;
    })
    .filter((h): h is Holder => !!h);

  const cutoff = new Date(Date.now() - 2 * 365 * 86_400_000).toISOString().slice(0, 10);
  const trades = parseTrades(rowsOf(ins?.transactionTable?.table)).filter((x) => x.date >= cutoff);
  const holdings = latestHoldings(trades).filter((h) => h.held > 0);
  const insiders: Holder[] = holdings.map((h) => ({ name: h.name, kind: 'insider', shares: h.held, pct: pctOf(h.held), change: null, date: h.date }));
  const insiderShares = holdings.reduce((a, h) => a + h.held, 0);

  const out: Ownership = {
    asOf: institutions.map((h) => h.date).filter((d): d is string => !!d).sort().at(-1) ?? null,
    sharesOutstanding: outstanding,
    institutionsPct: instPct !== null ? instPct / 100 : null,
    insidersPct: outstanding && insiderShares ? Math.min(insiderShares / outstanding, 1) : null,
    institutionCount: active['Total Institutional Shares'] ?? null,
    activity: Object.keys(active).length
      ? { increased: active['Increased Positions'] ?? 0, decreased: active['Decreased Positions'] ?? 0, opened: newSold['New Positions'] ?? 0, closed: newSold['Sold Out Positions'] ?? 0 }
      : null,
    top: [...institutions, ...insiders].sort((a, b) => b.shares - a.shares).slice(0, 12),
    trades,
    error: null,
  };
  await cacheSet(key, out);
  return out;
}

// ---------------------------------------------------------------- leadership

const PeopleOutput = z.object({
  executives: z.array(z.object({ name: z.string(), title: z.string(), age: z.number().int().nullable(), since: z.string().nullable().describe('Year they took the current role or joined, only if stated, e.g. "2019".') })),
  board: z.array(z.object({ name: z.string(), role: z.string().describe('"Director", or e.g. "Chair", "Executive Chairman and Director", "Lead Independent Director", as printed.') })),
});

const SYSTEM = `You list a US-listed company's executive officers and board of directors from its annual report (10-K), for a private investor.

- Use only the text given: the "executive officers" section (if present) and the signatures page.
- Executives: people the text names as executive officers, with their title as printed, age if printed, and the year they took the role or joined only if printed.
- Board: everyone who signs as a director (or chair), with the capacity printed next to their name. Include executives who also sign as director.
- Copy names exactly as printed. Do not add anyone who is not in the text.`;

function windows(doc: string): string | null {
  const parts: string[] = [];
  const eo = doc.search(/\n[^\n]{0,40}(information about (our )?executive officers|executive officers of (the registrant|the company|[a-z]+)|our executive officers)[^\n]{0,40}\n/i);
  if (eo >= 0) parts.push(`<section name="executive officers">\n${doc.slice(eo, eo + 12_000)}\n</section>`);
  // The signatures page: the last "SIGNATURES" heading followed by /s/ lines.
  let sig = -1;
  for (const m of doc.matchAll(/\n\s*signatures?\s*\n/gi)) if (doc.slice(m.index!, m.index! + 4000).includes('/s/')) sig = m.index!;
  if (sig < 0) sig = doc.lastIndexOf('/s/') > 0 ? Math.max(0, doc.lastIndexOf('/s/') - 6000) : -1;
  if (sig >= 0) parts.push(`<section name="signatures">\n${doc.slice(sig, sig + 9000)}\n</section>`);
  return parts.length ? parts.join('\n\n') : null;
}

export async function leadership(ds: Dataset, holdings: { name: string; held: number }[]): Promise<Leadership> {
  const filing = ds.latestAnnualFiling;
  const none = (note: string): Leadership => ({ executives: [], board: [], source: null, note });
  if (!filing || !/^10-K/.test(filing.form)) return none('Leadership is read from the annual report (10-K); this company files a different form.');
  if (!aiConfigured()) return none('Reading the leadership needs the AI service, which is not configured on this server.');
  const key = `ai:people:v1:${filing.accn}`;
  let base = (await cacheGet<Leadership>(key, Number.MAX_SAFE_INTEGER))?.value ?? null;
  if (!base) {
    const doc = await filingText(filing.url);
    const text = windows(doc);
    if (!text) return none("Couldn't find the executive officers or signatures in the annual report.");
    const res = await (await aiClient()).messages.parse({
      model: AI_MODEL,
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: 'low', format: zodOutputFormat(PeopleOutput) },
      messages: [{ role: 'user', content: `Company: ${ds.identity.name}. ${filing.form} for the period ended ${filing.reportDate}.\n\n${text}\n\nList the executives and the board.` }],
    });
    const out = res.parsed_output;
    if (!out) return none("The annual report couldn't be read for leadership. Try again later.");
    // Keep only names that are in the filing text.
    const plain = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const inText = (n: string) => {
      const last = n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().split(/\s+/).at(-1) ?? '';
      return last.length > 1 && plain.includes(last);
    };
    const dedupe = <T extends { name: string }>(xs: T[]) => xs.filter((p, i) => xs.findIndex((q) => sameName(q.name, p.name)) === i);
    base = {
      executives: dedupe(out.executives.filter((e) => inText(e.name))).map((e) => ({ name: e.name.trim(), title: e.title.trim(), age: e.age, since: e.since, shares: null })),
      board: dedupe(out.board.filter((b) => inText(b.name))).map((b) => ({ name: b.name.trim(), title: b.role.trim(), age: null, since: null, shares: null })),
      source: { label: `${filing.form} for ${filing.reportDate?.slice(0, 4) ?? ''}, executive officers and signatures`, url: filing.url },
      note: null,
    };
    await cacheSet(key, base);
  }
  const sharesOf = (n: string) => holdings.find((h) => sameName(h.name, n))?.held ?? null;
  return {
    ...base,
    executives: base.executives.map((e) => ({ ...e, shares: sharesOf(e.name) })),
    board: base.board.map((b) => ({ ...b, shares: sharesOf(b.name) })),
  };
}
