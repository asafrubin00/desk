import 'server-only';

// Ask the Desk: a chat that knows our portfolio, plans and watchlists, and (on a company
// page) that company's figures, and can search the web for news. Also behind "Catch me up".

import Anthropic from '@anthropic-ai/sdk';
import { aiClient } from './demo';
import { AI_MODEL, aiConfigured } from './ai';
import { bookDashboard } from './books';
import { demoMode } from './demo';
import { companyTable } from './companies';
import { allPlans } from './plans';
import { companyProfile } from './profile';
import type { User } from './session';
import { SEARCHING } from '../ask';

export interface AskMessage {
  role: 'user' | 'assistant';
  content: string;
}

const pct = (n: number | null | undefined, dp = 1) => (n === null || n === undefined ? 'n/a' : `${n >= 0 ? '+' : ''}${(n * 100).toFixed(dp)}%`);
const money = (n: number | null | undefined, ccy = 'USD') => (n === null || n === undefined ? 'n/a' : `${ccy === 'USD' ? '$' : ccy === 'GBP' ? '£' : `${ccy} `}${Math.round(n).toLocaleString('en-GB')}`);

const SYSTEM = `You are the assistant inside Desk, a private investor's research and portfolio desk. They are learning to invest with a small practice account and want plain, honest answers.

How to answer:
- Plain English, short sentences, British spelling. Lead with the answer. Usually 3 to 8 sentences; use a short list only when it really helps.
- Never use em dashes. Use commas, colons or full stops instead.
- Use the Desk data below for anything about our holdings, plans, watchlists or a company's figures. Say where a number comes from when it matters ("on the Desk", "in the 10-Q", "Reuters reported").
- Search the web for news, recent results and anything after the data's date. Prefer primary sources (company releases, filings) and reputable outlets. Give dates.
- Never invent figures. If you don't know or can't find it, say so.
- You can give a view, but make the reasoning visible and don't overstate certainty. This is an internal tool; no disclaimers needed beyond a short caveat where it truly matters.
- When a company has a results plan and results are near or just out, check each "look for" item and say which rule it points to, with the numbers.`;

const BRIEF = `Catch me up on this company in about 4 or 5 plain sentences, like a colleague would: what has happened recently (latest results or news, with dates and the share price reaction), anything in the industry that matters, and where analysts stand. If its results are within the next two weeks, start with our results plan: what we'll look for and what we'll do. If it reported in the last week, check the results against each item in our plan and say which rule it points to, with the numbers you found. Finish with one line on what to watch next.`;

// The Desk data changes slowly next to a chat, so it is built once every few minutes.
const memo = new Map<string, { at: number; text: Promise<string> }>();
function deskContext(ticker: string | null): Promise<string> {
  const key = ticker ?? '';
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.text;
  const text = buildContext(ticker);
  memo.set(key, { at: Date.now(), text });
  text.catch(() => memo.delete(key));
  return text;
}

async function buildContext(ticker: string | null): Promise<string> {
  const [book, plans, table] = await Promise.all([bookDashboard().catch(() => null), allPlans().catch(() => ({})), companyTable().catch(() => null)]);
  const lines: string[] = [`Today: ${new Date().toISOString().slice(0, 10)}.`];
  if (book) {
    const c = book.currency;
    lines.push(`\n${demoMode() ? 'Sample portfolio (made up for the public demo' : 'Portfolio (Trading 212 account'}; figures in ${c}): value ${money(book.summary.value, c)}, cash ${money(book.summary.cash, c)}.`);
    for (const h of book.holdings)
      lines.push(
        `- ${h.ticker} ${h.name} (${h.bucket}): ${h.qty} shares, avg cost ${money(h.avgCost, c)}, value ${money(h.value, c)}, weight ${pct(h.weight)}${h.target ? ` (target ${pct(h.target, 0)})` : ''}, gain ${pct(h.gainPct)}${h.earnings ? `, next results ${h.earnings.date}` : ''}.${h.why ? ` Why: ${h.why}` : ''}${h.trigger ? ` Sell trigger: ${h.trigger}` : ''}`,
      );
  }
  const planList = Object.entries(plans);
  if (planList.length) {
    lines.push('\nResults plans:');
    for (const [t, p] of planList) lines.push(`- ${t}: look for ${p.lookFor.join('; ') || 'n/a'}. ${p.rules.map((r) => `${r.action.toUpperCase()} if ${r.when}`).join(' ')}${p.draft ? ' (starting plan, not yet confirmed)' : ''}`);
  }
  if (table) {
    lines.push(`\nWatchlists: ${table.watchlists.map((w) => `${w.name} (${w.tickers.join(', ') || 'empty'})`).join('; ') || 'none'}.`);
    lines.push(`Companies we follow: ${table.rows.map((r) => r.ticker).join(', ')}.`);
  }
  if (ticker) {
    const p = await companyProfile(ticker).catch(() => null);
    if (p) {
      lines.push(`\nThe company on screen: ${p.name} (${p.ticker}). ${p.tagline}`);
      lines.push(`Price ${p.quote.currency} ${p.quote.price ?? 'n/a'} (${pct(p.quote.changePct, 2)} today).`);
      const h = p.history;
      const back = (days: number) => {
        const d = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
        const base = [...h].reverse().find((x) => x.date <= d);
        return base && h.at(-1) ? h.at(-1)!.close / base.close - 1 : null;
      };
      lines.push(`Moves: 1 month ${pct(back(30))}, 1 year ${pct(back(365))}.`);
      if (p.analyst) lines.push(`Analysts (Nasdaq): ${p.analyst.consensus ?? 'n/a'}, average target ${money(p.analyst.target)}.`);
      if (p.position.nextResults) lines.push(`Next results: ${p.position.nextResults.date}${p.position.nextResults.confirmed ? ' (confirmed)' : ' (estimated)'}.`);
      const fy = p.annual.at(-1);
      const prev = p.annual.at(-2);
      if (fy) lines.push(`${fy.label}: revenue ${money(fy.values.revenue)}${prev?.values.revenue && fy.values.revenue ? ` (${pct(fy.values.revenue / prev.values.revenue - 1)})` : ''}, net profit ${money(fy.values.netIncome)}, free cash flow ${money(fy.values.fcf)}.`);
      if (p.insight) {
        lines.push(`Spidergram: ${p.insight.axes.map((a) => `${a.label} ${a.score}/6`).join(', ')}.`);
        if (p.insight.fair) {
          const f = p.insight.fair;
          lines.push(
            `Desk fair value (rough cash flow model, can be well off): $${f.fairValue.toFixed(2)} (range $${f.low?.toFixed(2) ?? '?'} to $${f.high?.toFixed(2) ?? '?'}), price is ${pct(f.gap, 0)} against it; verdict: ${f.verdict}.${f.implied !== null ? ` The price assumes about ${pct(f.implied, 0)} cash flow growth in year 1.` : ''} ${f.notes.join(' ')}`,
          );
        }
      }
      const pos = p.position;
      lines.push(`Position: ${pos.held ? `${pos.held.qty} shares (${pos.held.bucket}), gain ${pct(pos.held.gainPct)}` : 'not held'}${pos.watchlists.length ? `; on watchlists ${pos.watchlists.join(', ')}` : ''}.`);
      if (p.plan) lines.push(`Our results plan for it: look for ${p.plan.lookFor.join('; ')}. ${p.plan.rules.map((r) => `${r.action.toUpperCase()} if ${r.when}`).join(' ')}`);
    }
  }
  return lines.join('\n');
}

/** Streams the answer as plain text chunks, then a "Sources" list from the web search citations. */
export async function* ask(messages: AskMessage[], opts: { ticker: string | null; brief: boolean; user: User }): AsyncGenerator<string> {
  if (!aiConfigured()) {
    yield 'The AI service is not configured on this server, so I can’t answer yet.';
    return;
  }
  const context = await deskContext(opts.ticker);
  const history: Anthropic.MessageParam[] = messages.slice(-16).map((m) => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (opts.brief && history.length && history.at(-1)!.role === 'user') history[history.length - 1] = { role: 'user', content: `${history.at(-1)!.content}\n\n${BRIEF}` };
  const client = await aiClient();
  const sources = new Map<string, string>();
  const name = demoMode() ? 'a visitor trying the public demo' : 'the owner';
  for (let turn = 0; turn < 3; turn++) {
    const stream = client.messages.stream({
      model: AI_MODEL,
      max_tokens: 3000,
      system: [
        { type: 'text', text: SYSTEM },
        { type: 'text', text: `You're talking to ${name}.\n\nDesk data:\n${context}` },
      ],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
      messages: history,
    });
    for await (const ev of stream) {
      if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') yield ev.delta.text;
        else if (ev.delta.type === 'citations_delta' && ev.delta.citation.type === 'web_search_result_location') sources.set(ev.delta.citation.url, ev.delta.citation.title ?? ev.delta.citation.url);
      } else if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') {
        // Tells the page it's searching, so the pause doesn't look like a hang.
        yield SEARCHING;
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason !== 'pause_turn') break;
    history.push({ role: 'assistant', content: final.content });
  }
  if (sources.size) yield `\n\nSources: ${[...sources].slice(0, 6).map(([url, title]) => `[${title.replace(/[[\]]/g, '')}](${url})`).join(' · ')}`;
}
