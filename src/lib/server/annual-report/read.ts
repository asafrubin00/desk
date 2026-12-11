import 'server-only';

// Reading the key figures from an uploaded annual report.
//
// The model is given the text of the pages that hold the financial statements and
// returns each figure as printed, with the page and the line it came from. It does no
// arithmetic. The server then checks every figure: the quoted line must be on the
// cited page, the printed number must be in the line, and the unit multiplier must be
// a usual one. Figures that fail are shown to the reader as unverified and are not used
// unless a person enters them. Cross-checks (EPS against profit ÷ shares) catch unit
// mistakes.

import { aiClient } from '../demo';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { AR_FIELDS, arFieldOf, type ArExtraction, type ArFigure, type ArYear } from '@/lib/annual-report';
import { AI_MODEL, aiConfigured } from '../ai';
import { statementPages } from './pages';

const PAGE_LIMIT = 9000;
const FIELD_KEYS = AR_FIELDS.map((f) => f.key) as [string, ...string[]];

const Output = z.object({
  company: z.string().describe('Company name as printed on the report.'),
  currency: z.string().describe('ISO 4217 code of the currency the financial statements are presented in, e.g. GBP, EUR, ZAR.'),
  years: z
    .array(z.object({ periodStart: z.string().describe('YYYY-MM-DD'), periodEnd: z.string().describe('YYYY-MM-DD') }))
    .describe('Financial years covered by the primary statements and any multi-year summary, most recent first.'),
  figures: z.array(
    z.object({
      field: z.enum(FIELD_KEYS),
      periodEnd: z.string().describe('YYYY-MM-DD year end the figure belongs to.'),
      printed: z.string().describe('The number exactly as printed, including any parentheses or minus sign, e.g. "(1,234)" or "26.9".'),
      multiplier: z
        .number()
        .describe('Multiply the printed number by this to get full units: 1000000 when the column is in millions (£m, $m, Rm), 1000 for thousands, 0.01 when a per-share figure is in pence or cents, 1 otherwise. For share counts in millions use 1000000.'),
      page: z.number().int().describe('Page number (from the page tag) the figure is printed on.'),
      quote: z.string().describe('The line exactly as it appears on that page, containing the label and the printed number (copy the text, do not rephrase).'),
    }),
  ),
  checks: z.array(z.string()).describe('Anything a reader should know: restatements, discontinued operations, non-standard definitions. Short sentences. Empty if none.'),
});

const SYSTEM = `You read a listed company's annual report for a private investor and transcribe key figures from its financial statements.

Rules:
- Use only the page text provided. Never use outside knowledge or fill gaps from memory.
- Transcribe numbers exactly as printed. Do not calculate, add, convert or round. If a figure needs adding up from several lines, leave it out unless the report prints the total.
- Prefer the primary statements (income statement, balance sheet, cash flow statement) and the earnings-per-share note. Use the statutory (reported) figures, not adjusted or underlying measures.
- Give the figure for each year the statements show (usually the current year and the prior-year comparative), and for further years only from a printed multi-year summary.
- For each figure give the page number from the page tag and copy the line it is on exactly.
- Get the units right: statement columns are usually in millions; earnings per share are often in pence or cents.
- If a field is not printed, omit it. Fewer, correct figures are better than complete-looking ones.
- The document may be an IPO prospectus or an SEC filing rather than an annual report. Use only the audited full financial years of the company named below (the issuer). Ignore interim periods (three, six or nine months, quarters), pro forma or "as adjusted" columns, and the separate financial statements of businesses it acquired.`;

const norm = (s: string) =>
  s
    .replace(/[−–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const digitsOf = (s: string) => s.replace(/[^\d.]/g, '');

const MULTIPLIERS = [0.01, 1, 1e3, 1e5, 1e6, 1e7, 1e9];

/** "(1,234.5)" -> -1234.5; "26.9" -> 26.9; "-12" -> -12. Null if not a number. */
export function parsePrinted(p: string): number | null {
  const t = p.trim().replace(/[−–—]/g, '-');
  const neg = /^\(.*\)$/.test(t) || /^-/.test(t);
  const n = Number(t.replace(/[(),\s£$€-]/g, '').replace(/[a-z]+$/i, ''));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Checks one figure against the page text and works out its value. */
export function verifyFigure(f: Omit<ArFigure, 'value' | 'status' | 'why'>, pages: string[], pageSet: number[]): ArFigure {
  const meta = arFieldOf(f.field);
  const out = (status: ArFigure['status'], value: number | null, why?: string, page = f.page): ArFigure => ({ ...f, page, value, status, ...(why ? { why } : {}) });
  const q = norm(f.quote);
  if (q.length < 6) return out('unverified', null, 'The quoted line is too short to check.');
  let page = f.page;
  if (!norm(pages[page - 1] ?? '').includes(q)) {
    const found = pageSet.find((p) => norm(pages[p - 1] ?? '').includes(q));
    if (!found) return out('unverified', null, 'The quoted line was not found in the report.');
    page = found;
  }
  const printedDigits = digitsOf(f.printed);
  if (!printedDigits || !digitsOf(f.quote).includes(printedDigits)) return out('unverified', null, `The number ${f.printed} is not in the quoted line.`, page);
  if (!MULTIPLIERS.includes(f.multiplier)) return out('unverified', null, `Unusual unit multiplier (${f.multiplier}).`, page);
  if (meta?.kind === 'perShare' && f.multiplier > 1) return out('unverified', null, 'A per-share figure cannot be in thousands or millions.', page);
  const n = parsePrinted(f.printed);
  if (n === null) return out('unverified', null, `Could not read ${f.printed} as a number.`, page);
  let value = n * f.multiplier;
  if (meta?.positive) value = Math.abs(value);
  return out('verified', value, undefined, page);
}

/**
 * Tax is stored as a positive charge (as US filings do). Reports print a charge either
 * as a positive number or in brackets, so the sign is taken from the statement itself:
 * profit before tax less the charge should come close to profit for the year.
 */
export function normaliseTax(figs: ArFigure[]): ArFigure[] {
  return figs.map((f) => {
    if (f.field !== 'incomeTax' || f.value === null || f.status === 'unverified') return f;
    const pre = figs.find((x) => x.field === 'pretaxIncome' && x.periodEnd === f.periodEnd && x.value !== null)?.value;
    const ni = figs.find((x) => x.field === 'netIncome' && x.periodEnd === f.periodEnd && x.value !== null)?.value;
    if (pre === undefined || pre === null || ni === undefined || ni === null) return /^\(/.test(f.printed.trim()) ? { ...f, value: -f.value } : f;
    const asPrinted = Math.abs(pre - f.value - ni);
    const flipped = Math.abs(pre + f.value - ni);
    return flipped < asPrinted ? { ...f, value: -f.value } : f;
  });
}

/** Cross-checks that catch unit mistakes. Returns sentences for the reader. */
export function crossChecks(figs: ArFigure[], years: ArYear[]): string[] {
  const out: string[] = [];
  const get = (field: string, end: string) => figs.find((f) => f.field === field && f.periodEnd === end && f.status !== 'unverified')?.value ?? null;
  for (const y of years) {
    const ni = get('netIncome', y.periodEnd);
    const sh = get('dilutedShares', y.periodEnd);
    const eps = get('epsDiluted', y.periodEnd);
    if (ni !== null && sh && eps) {
      const implied = ni / sh;
      if (Math.abs(implied / eps - 1) > 0.1)
        out.push(`${y.periodEnd.slice(0, 4)}: profit ÷ diluted shares is ${implied.toFixed(3)} per share against reported diluted EPS of ${eps.toFixed(3)}. Check the units of the share count and EPS.`);
    }
    const eq = get('equity', y.periodEnd);
    const ta = get('totalAssets', y.periodEnd);
    if (eq !== null && ta !== null && Math.abs(eq) > ta) out.push(`${y.periodEnd.slice(0, 4)}: equity is larger than total assets. Check the units.`);
  }
  return out;
}

export async function readAnnualReport(input: {
  files: { name: string; pages: string[] }[];
  userEmail: string;
  sourceUrl: string | null;
  /** The listing's company name, so a prospectus's other entities are ignored. */
  company?: string;
}): Promise<ArExtraction> {
  if (!aiConfigured()) throw new Error('Reading annual reports needs the AI service, which is not configured on this server.');
  // One combined page sequence across files, so page numbers stay unique.
  const all: string[] = [];
  const files: ArExtraction['files'] = [];
  const offsets: number[] = [];
  for (const f of input.files) {
    offsets.push(all.length);
    all.push(...f.pages);
  }
  const chosen: number[] = [];
  input.files.forEach((f, i) => {
    const local = statementPages(f.pages);
    files.push({ name: f.name, pages: f.pages.length, readPages: local });
    chosen.push(...local.map((p) => p + offsets[i]));
  });
  if (!chosen.length) throw new Error("Couldn't find the financial statements in this document. Is it the full annual report (not a summary or results presentation), with text rather than scanned images?");

  const label = (p: number) => {
    const i = offsets.findLastIndex((o) => o < p);
    return input.files.length > 1 ? `${input.files[i].name}, page ${p - offsets[i]}` : `page ${p}`;
  };
  const content = chosen.map((p) => `<page n="${p}" label="${label(p)}">\n${all[p - 1].slice(0, PAGE_LIMIT)}\n</page>`).join('\n\n');
  const fieldList = AR_FIELDS.map((f) => `- ${f.key}: ${f.label}. ${f.hint}`).join('\n');

  const client = await aiClient();
  const response = await client.messages.parse({
    model: AI_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'medium', format: zodOutputFormat(Output) },
    messages: [
      {
        role: 'user',
        content: `${input.company ? `Company: ${input.company}\n\n` : ''}Fields to transcribe:\n${fieldList}\n\nPages from the report${input.files.length > 1 ? 's' : ''}:\n\n${content}\n\nTranscribe the figures.`,
      },
    ],
  });
  if (response.stop_reason === 'refusal') throw new Error('The model declined to read this report.');
  if (response.stop_reason === 'max_tokens') throw new Error('The reading was cut off before completion; try again.');
  const out = response.parsed_output;
  if (!out) throw new Error('The model returned output that did not match the expected structure.');

  const years = [...new Map(out.years.filter((y) => /^\d{4}-\d{2}-\d{2}$/.test(y.periodEnd)).map((y) => [y.periodEnd, y])).values()].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const seen = new Set<string>();
  const figures: ArFigure[] = [];
  for (const f of out.figures) {
    const v = verifyFigure(f, all, chosen);
    const k = `${v.field}|${v.periodEnd}`;
    // One figure per field and year: the first verified one wins.
    if (seen.has(k)) {
      const i = figures.findIndex((x) => `${x.field}|${x.periodEnd}` === k);
      if (figures[i].status === 'unverified' && v.status === 'verified') figures[i] = v;
      continue;
    }
    seen.add(k);
    figures.push(v);
  }
  // Report page numbers per file, not the combined sequence.
  const local = normaliseTax(figures).map((f) => {
    const i = offsets.findLastIndex((o) => o < f.page);
    return { ...f, page: f.page - (offsets[i] ?? 0), ...(input.files.length > 1 ? { file: input.files[i].name } : {}) };
  });
  return {
    id: crypto.randomUUID(),
    company: out.company.trim(),
    currency: out.currency.trim().toUpperCase(),
    years,
    figures: local,
    files,
    checks: [...out.checks.filter((c) => c.trim()), ...crossChecks(local, years)],
    model: AI_MODEL,
    readAt: new Date().toISOString(),
    readBy: input.userEmail,
    sourceUrl: input.sourceUrl,
  };
}
