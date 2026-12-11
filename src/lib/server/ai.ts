import 'server-only';

// AI drafting from the latest annual report.
//
// The model reads sections of the 10-K and drafts answers to a few factual questions.
// It is required to support every claim with a verbatim quote from the filing. The
// server then checks each quote against the filing text; a claim whose quote cannot be
// found, or which states a number that does not appear in its quote, is rejected and
// shown to the reader as rejected - never merged into the draft. The model performs
// no arithmetic and supplies no figures of its own.
//
// Drafts land as "AI draft" answers that count as incomplete until a person accepts
// or rewrites them.

import { aiClient } from './demo';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Answer, Evidence } from '../assessment';
import type { Dataset } from '../dataset';
import { cacheGet, cacheSet } from './db';
import { filingText } from './sec';

export const AI_MODEL = 'claude-opus-5';
const SECTION_LIMIT = 100_000;

export const DRAFTABLE = ['business', 'risks', 'evidence', 'unknowns', 'monitoring'] as const;
type Draftable = (typeof DRAFTABLE)[number];

const SECTION_IDS = ['business', 'risk-factors', 'mdna'] as const;
type SectionId = (typeof SECTION_IDS)[number];

const SECTION_LABEL: Record<SectionId, string> = {
  business: 'Item 1. Business',
  'risk-factors': 'Item 1A. Risk Factors',
  mdna: "Item 7. Management's Discussion and Analysis",
};

interface Section {
  id: SectionId;
  text: string;
  truncated: boolean;
  fullLength: number;
}

/**
 * Locate a 10-K item. The heading appears first in the table of contents and again at
 * the start of the item; the body is the occurrence followed by the longest run of
 * text before the next item heading.
 */
export function extractSection(doc: string, start: RegExp, end: RegExp): string | null {
  const starts = [...doc.matchAll(new RegExp(start.source, 'gi'))].map((m) => m.index!);
  let best: [number, number] | null = null;
  for (const s of starts) {
    const tail = doc.slice(s + 20);
    const e = tail.search(new RegExp(end.source, 'i'));
    const stop = e === -1 ? Math.min(doc.length, s + 200_000) : s + 20 + e;
    if (!best || stop - s > best[1] - best[0]) best = [s, stop];
  }
  if (!best || best[1] - best[0] < 1500) return null;
  return doc.slice(best[0], best[1]).trim();
}

/** A heading word that tolerates stray spaces between letters ("RIS K"). */
const w = (word: string) => word.split('').join('\\s?');

export function sectionsFrom(doc: string): Section[] {
  const item = (n: string, title: string) => new RegExp(`item\\s*${n}\\s*\\.?\\s*[-–-]?\\s*${title}`);
  const specs: [SectionId, RegExp, RegExp][] = [
    ['business', item('1', `${w('business')}\\b`), item('1a', `${w('risk')}\\s*${w('factors')}`)],
    ['risk-factors', item('1a', `${w('risk')}\\s*${w('factors')}`), /item\s*1b\s*\.?|item\s*1c\s*\.?|item\s*2\s*\.?\s*[-–-]?\s*properties/],
    ['mdna', item('7', `${w('management')}[’'\`s\\s]*${w('discussion')}`), /item\s*7a\s*\.?|item\s*8\s*\.?\s*[-–-]?\s*financial\s*statements/],
  ];
  const out: Section[] = [];
  for (const [id, s, e] of specs) {
    const text = extractSection(doc, s, e);
    if (!text) continue;
    out.push({ id, text: text.slice(0, SECTION_LIMIT), truncated: text.length > SECTION_LIMIT, fullLength: text.length });
  }
  return out;
}

const normalise = (s: string) =>
  s
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[-–‑]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Numbers stated in a claim (years, amounts, percentages), normalised for comparison. */
export function numbersIn(text: string): string[] {
  return [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, '')).filter((n) => n.length > 0);
}

export function verifyClaim(claim: { text: string; quote: string }, source: string): { ok: true } | { ok: false; why: string } {
  const q = normalise(claim.quote);
  if (q.length < 20) return { ok: false, why: 'Supporting quote is too short to verify.' };
  if (!normalise(source).includes(q)) return { ok: false, why: 'The quoted text was not found in the filing.' };
  const quoteNums = new Set(numbersIn(claim.quote));
  const stray = numbersIn(claim.text).filter((n) => !quoteNums.has(n));
  if (stray.length) return { ok: false, why: `States ${stray.join(', ')}, which does not appear in the supporting quote.` };
  return { ok: true };
}

const Claim = z.object({
  text: z.string().describe('One concise factual statement in plain English.'),
  quote: z.string().describe('Exact, verbatim sentence or phrase copied from the filing text that supports the statement.'),
  section: z.enum(SECTION_IDS),
});

const Output = z.object({
  business: z.array(Claim).describe('What the company sells, to whom, and how it makes money. 3–5 claims.'),
  risks: z.array(Claim).describe('The principal business risks the company itself describes. 3–5 claims, most consequential first.'),
  evidence: z.array(Claim).describe('The strongest specific facts in the filing relevant to an investment case. 3–5 claims.'),
  monitoring: z.array(Claim).describe('Metrics or disclosures the company reports that an owner could track. 3–4 claims.'),
  openQuestions: z
    .array(
      z.object({
        question: z.string(),
        why: z.string().describe('Why it matters to an owner, in one sentence.'),
        quote: z.string().describe('Verbatim passage from the filing that raises the question.'),
        section: z.enum(SECTION_IDS),
      }),
    )
    .describe('Material questions the filing leaves unanswered. 3–5 items.'),
});

const SYSTEM = `You help a private investor read a US company's annual report (Form 10-K).
You draft notes that the investor will check and rewrite. You do not recommend buying or selling.

Rules:
- Use only the filing text provided. Do not use outside knowledge, even if you are confident.
- Every claim must be supported by a verbatim quote copied exactly from the provided text, from the section you name. Quotes are machine-checked; a claim with an inexact quote is discarded.
- Do not calculate, estimate or round figures. Only state a number if it appears in your quote exactly as written. Do not add years, amounts or other numbers that are not in the quote - not even the fiscal year.
- Write plainly and specifically. No promotional language, no hedging filler, no generic statements that would fit any company.
- If the filing does not support a point, leave it out. Fewer, well-supported claims are better than complete-looking ones.
- Open questions are things the filing leaves unanswered that matter for owning the shares. Phrase them as questions, and quote the passage that raises each one; the same checks apply to any number in the question or its reason.`;

export interface DraftResult {
  answers: Partial<Record<Draftable, Answer>>;
  source: { url: string; form: string; filed: string; sections: { label: string; truncated: boolean; used: number; full: number }[] };
  model: string;
  generatedAt: string;
  rejectedCount: number;
}

export function aiConfigured() {
  return !!process.env.ANTHROPIC_API_KEY;
}

export async function draftFromFilings(ds: Dataset, userEmail: string, force = false): Promise<DraftResult> {
  const filing = ds.latestAnnualFiling;
  if (!filing) throw new Error('No annual report is available to draft from.');
  if (!filing.form.startsWith('10-K')) throw new Error(`AI drafting reads 10-K reports; the latest annual report is a ${filing.form}.`);
  if (!aiConfigured()) throw new Error('AI drafting is not configured (no ANTHROPIC_API_KEY on the server).');

  const cacheKey = `ai:draft:v2:${filing.accn}`;
  if (!force) {
    const hit = await cacheGet<DraftResult>(cacheKey, Number.MAX_SAFE_INTEGER);
    if (hit) return hit.value;
  }

  const doc = await filingText(filing.url);
  const sections = sectionsFrom(doc);
  if (!sections.length) throw new Error('Could not locate the Business, Risk Factors or MD&A sections in the filing text.');

  const client = await aiClient();
  const content = sections
    .map((s) => `<section id="${s.id}" title="${SECTION_LABEL[s.id]}"${s.truncated ? ' note="truncated"' : ''}>\n${s.text}\n</section>`)
    .join('\n\n');

  const response = await client.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'medium', format: zodOutputFormat(Output) },
    messages: [
      {
        role: 'user',
        content: `Company: ${ds.identity.name} (${ds.identity.ticker}). Filing: ${filing.form} for the period ended ${filing.reportDate}, filed ${filing.filed}.\n\n${content}\n\nDraft the notes.`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('The model declined to draft from this filing.');
  if (response.stop_reason === 'max_tokens') throw new Error('The draft was cut off before completion; try again.');
  const out = response.parsed_output;
  if (!out) throw new Error('The model returned output that did not match the expected structure.');

  const bySection = new Map(sections.map((s) => [s.id, s.text]));
  const now = new Date().toISOString();
  let rejectedCount = 0;
  const toAnswer = (claims: z.infer<typeof Claim>[]): Answer => {
    const evidence: Evidence[] = [];
    const lines: string[] = [];
    const rejectedClaims: { claim: string; why: string }[] = [];
    for (const c of claims) {
      const v = verifyClaim(c, bySection.get(c.section) ?? '');
      if (!v.ok) {
        rejectedClaims.push({ claim: c.text, why: v.why });
        rejectedCount++;
        continue;
      }
      evidence.push({
        quote: c.quote.trim(),
        sourceLabel: `${filing.form} ${filing.reportDate}, ${SECTION_LABEL[c.section]}`,
        url: `${filing.url}#:~:text=${encodeURIComponent(c.quote.trim().split(/\s+/).slice(0, 8).join(' '))}`,
        verified: true,
      });
      lines.push(`• ${c.text.trim()} [${evidence.length}]`);
    }
    return { text: lines.join('\n'), origin: 'ai', evidence, rejectedClaims, updatedBy: `AI draft (${AI_MODEL}) for ${userEmail}`, updatedAt: now };
  };

  const answers: DraftResult['answers'] = {
    business: toAnswer(out.business),
    risks: toAnswer(out.risks),
    evidence: toAnswer(out.evidence),
    monitoring: toAnswer(out.monitoring),
    unknowns: toAnswer(out.openQuestions.map((q) => ({ text: `${q.question.trim()} - ${q.why.trim()}`, quote: q.quote, section: q.section }))),
  };

  const result: DraftResult = {
    answers,
    source: {
      url: filing.url,
      form: filing.form,
      filed: filing.filed,
      sections: sections.map((s) => ({ label: SECTION_LABEL[s.id], truncated: s.truncated, used: s.text.length, full: s.fullLength })),
    },
    model: AI_MODEL,
    generatedAt: now,
    rejectedCount,
  };
  await cacheSet(cacheKey, result);
  return result;
}

// ------------------------------------------------------------------ company "About"

export interface AboutResult {
  /** Plain-English paragraph; every sentence was checked against the filing. */
  text: string;
  industry: string | null;
  segments: string[];
  source: { label: string; url: string };
  model: string;
  generatedAt: string;
  rejectedCount: number;
}

const AboutOutput = z.object({
  sentences: z
    .array(z.object({ text: z.string().describe('One plain-English sentence.'), quote: z.string().describe('Verbatim passage from the filing that supports it.') }))
    .describe('3 to 5 sentences: what the company does, how it makes money (main products, customers, where most revenue comes from), its main segments, and anything distinctive. Most important first.'),
  industry: z.string().describe('The industry or industries it operates in, in a few plain words (e.g. "Internet search and advertising; cloud computing").'),
  segments: z.array(z.string()).describe('Reportable segments by the names the filing uses. Empty if none are named.'),
});

const ABOUT_SYSTEM = `You write the short "About" paragraph on a company page for a private investor, from the business section of the company's own annual report.
Rules:
- Use only the filing text provided. No outside knowledge.
- Plain, direct English for an intelligent non-specialist. No promotional language, no jargon the reader would need to look up.
- Every sentence needs a verbatim supporting quote from the text; inexact quotes are discarded.
- State a number only if it appears in your quote exactly as written. No years or figures of your own.
- Describe the business; do not recommend or judge it.`;

/**
 * The body of an item that starts on its own line (a real heading, not a cross-reference
 * such as "see Part I, Item 1 Business"), skipping the table of contents.
 */
export function headingSection(doc: string, start: RegExp, end: RegExp, min = 3000): string | null {
  for (const m of doc.matchAll(new RegExp(start.source, 'gi'))) {
    const at = m.index!;
    if (!/\n[ \t]*$/.test(doc.slice(Math.max(0, at - 12), at))) continue;
    const tail = doc.slice(at + 20);
    const e = tail.search(new RegExp(`\\n[ \\t]*(?:${end.source})`, 'i'));
    const body = doc.slice(at, e === -1 ? Math.min(doc.length, at + 120_000) : at + 20 + e).trim();
    if (body.length >= min) return body;
  }
  return null;
}

/** A checked summary of what the company does, from the latest 10-K (Item 1) or 20-F (Item 4). Cached per filing. */
export async function aboutFromFiling(ds: Dataset): Promise<AboutResult | null> {
  const filing = ds.latestAnnualFiling;
  if (!filing || !aiConfigured() || !/^(10-K|20-F|40-F)/.test(filing.form)) return null;
  const cacheKey = `ai:about:v1:${filing.accn}`;
  const hit = await cacheGet<AboutResult>(cacheKey, Number.MAX_SAFE_INTEGER);
  if (hit) return hit.value;

  const doc = await filingText(filing.url);
  let section: string | null;
  let label: string;
  if (filing.form.startsWith('10-K')) {
    section =
      headingSection(doc, /item\s*1\s*\.?\s*[-–]?\s*b\s?u\s?s\s?i\s?n\s?e\s?s\s?s\b/, /item\s*1a\b/) ??
      sectionsFrom(doc).find((s) => s.id === 'business')?.text ??
      null;
    label = 'Item 1. Business';
  } else {
    section = headingSection(doc, /item\s*4\s*\.?\s*[-–]?\s*information\s+on\s+the\s+company/, /item\s*4a\b|item\s*5\b/);
    label = 'Item 4. Information on the Company';
  }
  if (!section) return null;
  section = section.slice(0, 60_000);

  const client = await aiClient();
  const response = await client.messages.parse({
    model: AI_MODEL,
    max_tokens: 4000,
    system: ABOUT_SYSTEM,
    output_config: { effort: 'low', format: zodOutputFormat(AboutOutput) },
    messages: [{ role: 'user', content: `Company: ${ds.identity.name}. ${filing.form} for the period ended ${filing.reportDate}, ${label}:\n\n${section}\n\nWrite the About paragraph.` }],
  });
  const out = response.parsed_output;
  if (!out || response.stop_reason === 'refusal') return null;
  let rejectedCount = 0;
  const kept = out.sentences.filter((s) => {
    const ok = verifyClaim(s, section!).ok;
    if (!ok) rejectedCount++;
    return ok;
  });
  if (!kept.length) return null;
  const result: AboutResult = {
    text: kept.map((s) => s.text.trim()).join(' '),
    industry: out.industry.trim() || null,
    segments: out.segments.map((s) => s.trim()).filter(Boolean).slice(0, 6),
    source: { label: `${filing.form} for ${filing.reportDate?.slice(0, 4) ?? ''}, ${label}`, url: filing.url },
    model: AI_MODEL,
    generatedAt: new Date().toISOString(),
    rejectedCount,
  };
  await cacheSet(cacheKey, result);
  return result;
}

/** The About paragraph if it has already been written (no AI call). */
export async function cachedAbout(ds: Dataset): Promise<AboutResult | null> {
  const accn = ds.latestAnnualFiling?.accn;
  if (!accn) return null;
  return (await cacheGet<AboutResult>(`ai:about:v1:${accn}`, Number.MAX_SAFE_INTEGER))?.value ?? null;
}
