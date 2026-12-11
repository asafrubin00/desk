import 'server-only';

// "Find it for me": the latest annual report (or IPO prospectus) for a listing.
//
// Companies registered with the SEC are looked up on EDGAR directly (free, exact): the
// latest 10-K, 20-F or 40-F, or the IPO prospectus when there is no annual report yet.
// For everyone else the AI searches the web for the PDF on the company's own website.
// Either way the link is then downloaded and read like any other report.

import Anthropic from '@anthropic-ai/sdk';
import { aiClient } from '../demo';
import { z } from 'zod';
import type { ArListing } from '@/lib/annual-report';
import { AI_MODEL, aiConfigured } from '../ai';
import { cacheGet, cacheSet } from '../db';
import { filingUrl, lookupTicker, submissions } from '../sec';

export interface ReportCandidate {
  url: string;
  title: string;
  /** Financial year the report covers, e.g. "FY2025", when known. */
  year: string | null;
  kind: 'annual report' | 'prospectus' | 'other';
  source: 'SEC EDGAR' | 'web search';
}

const ANNUAL = ['10-K', '20-F', '40-F'];
const PROSPECTUS = ['424B4', '424B1', 'F-1/A', 'S-1/A', 'F-1', 'S-1'];

/** Latest annual report on EDGAR, plus the prospectus when it is newer (a recent IPO). */
export async function edgarCandidates(symbol: string): Promise<ReportCandidate[]> {
  const hit = await lookupTicker(symbol.replace(/\..*$/, '')).catch(() => null);
  if (!hit) return [];
  const s = await submissions(hit.cik).catch(() => null);
  if (!s) return [];
  const r = s.filings.recent;
  const idx = (forms: string[]) => r.form.findIndex((f) => forms.includes(f));
  const out: ReportCandidate[] = [];
  const a = idx(ANNUAL);
  const p = idx(PROSPECTUS);
  const add = (i: number, kind: ReportCandidate['kind']) =>
    out.push({
      url: filingUrl(hit.cik, r.accessionNumber[i], r.primaryDocument[i]),
      title: `${kind === 'prospectus' ? 'IPO prospectus' : 'Annual report'} (${r.form[i]}), filed ${new Date(`${r.filingDate[i]}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`,
      year: r.reportDate?.[i] ? `FY${r.reportDate[i].slice(0, 4)}` : null,
      kind,
      source: 'SEC EDGAR',
    });
  // Filings are newest first, so a lower index is more recent.
  if (p >= 0 && (a < 0 || p < a)) add(p, 'prospectus');
  if (a >= 0) add(a, 'annual report');
  return out;
}

const Found = z.object({
  candidates: z
    .array(
      z.object({
        url: z.string(),
        title: z.string(),
        year: z.string().nullable(),
        kind: z.enum(['annual report', 'prospectus', 'other']),
      }),
    )
    .max(4),
});

const SYSTEM = `You find a listed company's latest full-year annual report as a PDF, for a private investor whose software will download and read it.

- Search the web, then open the company's investor-relations page if needed to find the direct link to the PDF.
- Return direct links to PDF files on the company's own website (or its official report host). Not news articles, not summaries, not results presentations, not ESG or sustainability reports.
- The report must contain the full financial statements (an "annual report", "integrated annual report", "annual report and accounts", "universal registration document" or "20-F"). If the company listed recently and has no annual report yet, the IPO prospectus is acceptable.
- Prefer the most recent financial year. Give up to three links, best first.
- Only give links you saw in search results or fetched pages; never make up a link.

Reply with only a JSON object, no other text:
{"candidates":[{"url":"https://…","title":"short description","year":"FY2025" or null,"kind":"annual report" | "prospectus" | "other"}]}`;

/** Asks the AI to search the web for the report. Needs the AI service. */
export async function webCandidates(listing: ArListing): Promise<ReportCandidate[]> {
  if (!aiConfigured()) throw new Error('Finding reports automatically needs the AI service, which is not configured on this server.');
  const key = `ar:find:v1:${listing.symbol}`;
  const cached = await cacheGet<ReportCandidate[]>(key, 7 * 86_400_000);
  if (cached?.fresh && cached.value.length) return cached.value;

  const client = await aiClient();
  const messages: Anthropic.MessageParam[] = [
    {
      role: 'user',
      content: `Company: ${listing.name}\nListing: ${listing.symbol} on ${listing.exchange}\nToday: ${new Date().toISOString().slice(0, 10)}\n\nFind the link to its latest annual report PDF.`,
    },
  ];
  const seen = new Set<string>();
  let text = '';
  // Server-side tools can pause a long turn; continue it a couple of times.
  let tools: Anthropic.ToolUnion[] = [
    { type: 'web_search_20250305', name: 'web_search', max_uses: 5 },
    { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, max_content_tokens: 30_000 },
  ];
  // Server-side tools can pause a long turn; continue it a couple of times.
  for (let turn = 0; turn < 3; turn++) {
    let res: Anthropic.Message;
    try {
      res = await client.messages.create({ model: AI_MODEL, max_tokens: 4000, system: SYSTEM, tools, messages });
    } catch (e) {
      // If page fetching isn't available on this account, search alone still works.
      if (e instanceof Anthropic.BadRequestError && tools.length > 1 && turn === 0) {
        tools = tools.slice(0, 1);
        turn--;
        continue;
      }
      throw e;
    }
    text = '';
    for (const b of res.content) {
      if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const r of b.content) seen.add(r.url);
      if (b.type === 'web_fetch_tool_result' && 'url' in b.content) seen.add(b.content.url);
      // Only the text after the last tool result is the answer; earlier text is narration.
      if (b.type === 'web_search_tool_result' || b.type === 'web_fetch_tool_result') text = '';
      if (b.type === 'text') text += b.text;
    }
    if (res.stop_reason !== 'pause_turn') break;
    messages.push({ role: 'assistant', content: res.content });
  }
  const json = text.match(/\{[\s\S]*"candidates"[\s\S]*\}/)?.[0];
  if (!json) throw new Error("The search didn't come back with a report link. Paste the link or upload the PDF instead.");
  let parsed: z.infer<typeof Found>;
  try {
    parsed = Found.parse(JSON.parse(json));
  } catch {
    throw new Error("The search came back in a form we couldn't use. Try again, or paste the link instead.");
  }
  const out = parsed.candidates
    .filter((c) => /^https?:\/\//i.test(c.url))
    // Links that appeared in a search result or fetched page first; unseen ones may be guesses.
    .sort((a, b) => Number(seen.has(b.url) || [...seen].some((s) => b.url.startsWith(s))) - Number(seen.has(a.url) || [...seen].some((s) => a.url.startsWith(s))))
    .map((c): ReportCandidate => ({ ...c, source: 'web search' }));
  if (out.length) await cacheSet(key, out);
  return out;
}
