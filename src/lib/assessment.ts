// The assessment: seven questions, their answers, the decision and sign-offs.
//
// Shared by client and server. Answers record their origin so the UI can keep our
// words, AI drafts and accepted AI drafts visibly distinct, and so an unaccepted AI
// draft never counts as an answer.

import type { Dataset } from './dataset';
import type { Analysis, Assumptions } from './calc/analysis';

export const DRAFT_SCHEMA = 1;

export type Sleeve = 'core' | 'active' | 'asymmetric';
export type Choice = 'buy' | 'watch' | 'pass';

export interface Evidence {
  quote: string;
  sourceLabel: string;
  url: string;
  verified: boolean;
}

export interface Answer {
  text: string;
  /** The text holds formatting marks (lib/rich-text). Without this it is shown exactly as typed. */
  rich?: boolean;
  origin: 'human' | 'ai' | 'ai-accepted';
  evidence?: Evidence[];
  /** AI claims whose quotes could not be found in the source; shown, never merged. */
  rejectedClaims?: { claim: string; why: string }[];
  updatedBy?: string;
  updatedAt?: string;
}

export interface FieldDef {
  id: string;
  label: string;
  prompt: string;
  required: boolean;
  /** AI may draft this field from filings. */
  aiDraftable?: boolean;
  rows?: number;
}

export interface QuestionDef {
  n: number;
  id: string;
  title: string;
  short: string;
  fields: FieldDef[];
}

export const QUESTIONS: QuestionDef[] = [
  {
    n: 1, id: 'what', title: 'What are we buying?', short: 'What',
    fields: [
      { id: 'business', label: 'What the company sells and how it makes money', prompt: 'Products, customers, revenue model, main segments.', required: true, aiDraftable: true, rows: 5 },
      { id: 'risks', label: 'Principal business risks', prompt: 'The few risks that could genuinely impair the business - not a copy of the risk-factor list.', required: true, aiDraftable: true, rows: 5 },
      { id: 'sleeveRationale', label: 'Which sleeve or bucket it belongs in, and why', prompt: 'Which sleeve (the plan) or bucket (the live portfolio), and what about the business makes it fit.', required: true, rows: 3 },
    ],
  },
  {
    n: 2, id: 'why', title: 'Why do we want to own it?', short: 'Why',
    fields: [
      { id: 'thesis', label: 'Thesis (two or three sentences)', prompt: 'What we believe that makes this worth owning at this price.', required: true, rows: 3 },
      { id: 'drivers', label: 'Expected drivers of shareholder returns', prompt: 'Earnings growth, margin, multiple, dividends, buybacks - which, and roughly how much each.', required: true, rows: 3 },
      { id: 'whyNow', label: 'Why now', prompt: 'What makes this the time - or why timing does not matter.', required: true, rows: 2 },
      { id: 'vsAlternatives', label: 'Why this rather than a broad index or another available investment', prompt: 'Name the alternative and why this is expected to beat it after risk.', required: true, rows: 3 },
    ],
  },
  {
    n: 3, id: 'know', title: "What do we know and what don't we know?", short: 'Know',
    fields: [
      { id: 'evidence', label: 'Strongest dated evidence from primary sources', prompt: 'Each item with its source and date.', required: true, aiDraftable: true, rows: 5 },
      { id: 'assumptions', label: 'Assumptions (kept separate from facts)', prompt: 'What we are assuming, not what we know.', required: true, rows: 4 },
      { id: 'unknowns', label: 'Material unanswered questions', prompt: 'What we could not establish.', required: true, aiDraftable: true, rows: 4 },
      { id: 'neededBeforeInvesting', label: 'Answers needed before investing', prompt: 'Which unknowns must be resolved first, and how.', required: true, rows: 3 },
    ],
  },
  {
    n: 4, id: 'price', title: 'Does the price make sense?', short: 'Price',
    fields: [
      { id: 'sustainableEarnings', label: 'Sustainable earnings and cash generation - our view', prompt: 'Which earnings and cash-flow figure we treat as sustainable, and why. The worksheet shows the numbers.', required: true, rows: 4 },
      { id: 'scenarioView', label: 'Bear, base and bull - what each assumes', prompt: 'The story behind each case. The bear case is a plausible bad outcome, not the maximum loss.', required: true, rows: 4 },
      { id: 'marketImplied', label: 'What the current price seems to assume', prompt: 'Read the reverse DCF and multiples: is that expectation reasonable?', required: true, rows: 3 },
    ],
  },
  {
    n: 5, id: 'mind', title: 'What would change our minds?', short: 'Mind',
    fields: [
      { id: 'breakers', label: 'Developments that weaken or break the thesis', prompt: 'Observable things, not price moves.', required: true, rows: 4 },
      { id: 'monitoring', label: 'What we will monitor', prompt: 'Metrics and events, with where to find them.', required: true, aiDraftable: true, rows: 3 },
      { id: 'triggers', label: 'Review triggers', prompt: 'Events that prompt a review - not an automatic trade. A falling price alone is not a reason to buy more; reassess the case first.', required: true, rows: 3 },
    ],
  },
  {
    n: 6, id: 'fit', title: 'How does it fit our portfolio?', short: 'Fit',
    fields: [
      { id: 'concentrationNotes', label: 'Overlap and concentration - our view', prompt: 'Read the calculated overlap below; is the resulting exposure acceptable?', required: true, rows: 3 },
      { id: 'fundingCommitments', label: 'Future funding commitments', prompt: 'Planned additions, calls on capital, or "none".', required: false, rows: 2 },
    ],
  },
  {
    n: 7, id: 'decision', title: 'What is the decision?', short: 'Decision',
    fields: [
      { id: 'reasons', label: 'Reasons for the decision', prompt: 'Why Buy, Watch or Pass.', required: true, rows: 4 },
      { id: 'unresolved', label: 'Unresolved questions', prompt: 'What is still open, even if we proceed.', required: true, rows: 3 },
      { id: 'watchConditions', label: 'What would make a Watch investable', prompt: 'Price, evidence or event. Required for Watch.', required: false, rows: 2 },
    ],
  },
];

export interface Decision {
  choice: Choice | null;
  entryLow: number | null;
  entryHigh: number | null;
  sizePct: number | null;
  /** Where the money for a Buy comes from (cash sleeve, a sale, new capital). */
  fundingSource?: string;
  owner: string;
  nextReview: string;
}

/** Which portfolio an assessment is sizing for: the live broker account, or the paper plan. Drafts with none mean the live account. */
export type FitBook = 'live' | 'plan';
export type LiveBucket = 'core' | 'opportunistic';

export interface Fit {
  book?: FitBook;
  /** Plan sleeve. */
  sleeve: Sleeve | null;
  /** Live portfolio bucket: Core or Opportunistic. */
  bucket?: LiveBucket | null;
  positionPct: number | null;
  /** Sector or theme label used for concentration; matches the labels on holdings. */
  sector?: string;
}

export interface Draft {
  schema: number;
  dataset: Dataset;
  assumptions: Assumptions;
  answers: Record<string, Answer>;
  fit: Fit;
  decision: Decision;
}

// ------------------------------------------------------------------ portfolio

export interface Holding {
  id: string;
  name: string;
  ticker: string;
  kind: 'direct' | 'etf' | 'cash' | 'other';
  sleeve: Sleeve | 'cash';
  value: number;
  sector: string;
  /** For ETFs: look-through weights of individual tickers, e.g. { MSFT: 0.07 }. */
  lookThrough: Record<string, number>;
  note: string;
}

export interface Member {
  name: string;
  email: string;
}

export interface PortfolioSettings {
  name: string;
  totalSize: number;
  baseCurrency: string;
  /** Units of base currency per USD. Our input; a fetched rate is shown as a suggestion. */
  fxPerUsd: number | null;
  fxNote: string;
  targets: { core: number; active: number; asymmetric: number; cash: number };
  holdings: Holding[];
  members: Member[];
  stressDrawdown: number;
  /** Investment policy limits. Null means not set; nothing is assumed. */
  limits: IpsLimits;
}

export interface IpsLimits {
  /** Largest allowed exposure to one company, direct plus ETF look-through, as a share of the portfolio. */
  maxPositionPct: number | null;
  /** Largest allowed exposure to one sector or theme. */
  maxSectorPct: number | null;
  /** Other rules in words, shown beside the fit analysis. */
  notes: string;
}

export const DEFAULT_PORTFOLIO: PortfolioSettings = {
  name: 'Plan',
  totalSize: 10_000,
  baseCurrency: 'GBP',
  fxPerUsd: null,
  fxNote: '',
  targets: { core: 0.5, active: 0.35, asymmetric: 0.05, cash: 0.1 },
  holdings: [],
  members: [],
  stressDrawdown: 0.5,
  limits: { maxPositionPct: null, maxSectorPct: null, notes: '' },
};

export interface FitAnalysis {
  positionValue: number | null;
  sleeveTarget: number | null;
  sleeveCurrent: number;
  sleeveAfter: number | null;
  directOverlap: Holding[];
  etfOverlap: { holding: Holding; weight: number; exposure: number }[];
  totalExposurePct: number | null;
  sectorExposure: { sector: string; pct: number }[];
  bearImpactPct: number | null;
  stressImpactPct: number | null;
  bearLossPct: number | null;
  empty: boolean;
  notes: string[];
  sectorLabel: string;
  sectorAfterPct: number | null;
  /** IPS limits exceeded by this position, in words. */
  breaches: string[];
  limitsSet: boolean;
  book: FitBook;
  /** Live portfolio only: its figures, in the account currency. */
  live?: {
    currency: string;
    total: number;
    cash: number;
    cashAfter: number | null;
    cashFloor: number;
    /** This company after purchase, as a share of the portfolio. */
    shareAfter: number | null;
  };
}

/** Live figures an assessment sizes against, in the account currency. Built on the server from the portfolio dashboard. */
export interface FitContext {
  asOf: string;
  currency: string;
  total: number;
  cash: number;
  holdings: { ticker: string; value: number }[];
  rules: { maxSingle: number; minTrade: number; cashFloor: number };
}

export const bookOf = (fit: Fit): FitBook => fit.book ?? 'live';

export function fitAnalysis(p: PortfolioSettings, fit: Fit, ticker: string, sector: string, bearLossPct: number | null, live: FitContext | null = null): FitAnalysis {
  if (bookOf(fit) === 'live') return liveFitAnalysis(live, fit, ticker, bearLossPct, p.stressDrawdown);
  const T = p.totalSize > 0 ? p.totalSize : null;
  const positionValue = T && fit.positionPct !== null ? T * fit.positionPct : null;
  const invested = (s: Holding['sleeve']) => p.holdings.filter((h) => h.sleeve === s).reduce((t, h) => t + h.value, 0);
  const sleeveTarget = fit.sleeve ? p.targets[fit.sleeve] : null;
  const sleeveCurrent = fit.sleeve && T ? invested(fit.sleeve) / T : 0;
  const sleeveAfter = fit.sleeve && T && positionValue !== null ? (invested(fit.sleeve) + positionValue) / T : null;
  const t = ticker.toUpperCase();
  const directOverlap = p.holdings.filter((h) => h.kind === 'direct' && h.ticker.toUpperCase() === t);
  const etfOverlap = p.holdings
    .filter((h) => h.kind === 'etf' && h.lookThrough[t])
    .map((h) => ({ holding: h, weight: h.lookThrough[t], exposure: h.lookThrough[t] * h.value }));
  const existing = directOverlap.reduce((s, h) => s + h.value, 0) + etfOverlap.reduce((s, e) => s + e.exposure, 0);
  const totalExposurePct = T ? (existing + (positionValue ?? 0)) / T : null;
  const bySector = new Map<string, number>();
  for (const h of p.holdings) if (h.sector) bySector.set(h.sector, (bySector.get(h.sector) ?? 0) + h.value);
  const sectorLabel = (fit.sector ?? '').trim() || sector;
  if (sectorLabel && positionValue) bySector.set(sectorLabel, (bySector.get(sectorLabel) ?? 0) + positionValue);
  const sectorExposure = T ? [...bySector].map(([s, v]) => ({ sector: s, pct: v / T })).sort((a, b) => b.pct - a.pct) : [];
  const sectorAfterPct = T && sectorLabel ? (bySector.get(sectorLabel) ?? 0) / T : null;
  const limits = p.limits ?? DEFAULT_PORTFOLIO.limits;
  const pc = (n: number) => `${(n * 100).toFixed(1)}%`;
  const breaches: string[] = [];
  if (limits.maxPositionPct !== null && totalExposurePct !== null && totalExposurePct > limits.maxPositionPct + 1e-9)
    breaches.push(`Total exposure to ${ticker.toUpperCase()} would be ${pc(totalExposurePct)} of the portfolio, above the ${pc(limits.maxPositionPct)} single-company limit.`);
  if (limits.maxSectorPct !== null && sectorAfterPct !== null && positionValue && sectorAfterPct > limits.maxSectorPct + 1e-9)
    breaches.push(`${sectorLabel} would be ${pc(sectorAfterPct)} of the portfolio, above the ${pc(limits.maxSectorPct)} sector/theme limit.`);
  const notes: string[] = [];
  if (!p.holdings.length) notes.push('No holdings are entered yet, so overlap and concentration reflect this position alone.');
  if (sleeveTarget !== null && sleeveAfter !== null && sleeveAfter > sleeveTarget + 1e-9)
    notes.push(`The ${fit.sleeve} sleeve would be ${(sleeveAfter * 100).toFixed(1)}% of the portfolio against a ${(sleeveTarget * 100).toFixed(0)}% working target.`);
  return {
    positionValue,
    sleeveTarget,
    sleeveCurrent,
    sleeveAfter,
    directOverlap,
    etfOverlap,
    totalExposurePct,
    sectorExposure,
    bearLossPct,
    bearImpactPct: fit.positionPct !== null && bearLossPct !== null ? fit.positionPct * bearLossPct : null,
    stressImpactPct: fit.positionPct !== null ? -fit.positionPct * p.stressDrawdown : null,
    empty: !p.holdings.length,
    notes,
    sectorLabel,
    sectorAfterPct,
    breaches,
    limitsSet: limits.maxPositionPct !== null || limits.maxSectorPct !== null,
    book: 'plan',
  };
}

export const money0 = (n: number, ccy: string) => {
  const sym: Record<string, string> = { GBP: '£', USD: '$', EUR: '€', ZAR: 'R' };
  return `${sym[ccy] ?? `${ccy} `}${Math.round(n).toLocaleString('en-GB')}`;
};

/**
 * Sizing for the live portfolio. The size is a share of the whole portfolio, like the
 * holding targets. Checked against the portfolio rules: the most one company may be at
 * purchase, the smallest trade worth placing, and the cash floor.
 */
export function liveFitAnalysis(ctx: FitContext | null, fit: Fit, ticker: string, bearLossPct: number | null, stressDrawdown: number): FitAnalysis {
  const t = ticker.toUpperCase();
  const empty: FitAnalysis = {
    positionValue: null, sleeveTarget: null, sleeveCurrent: 0, sleeveAfter: null, directOverlap: [], etfOverlap: [], totalExposurePct: null,
    sectorExposure: [], bearImpactPct: null, stressImpactPct: null, bearLossPct, empty: true, notes: [], sectorLabel: '', sectorAfterPct: null,
    breaches: [], limitsSet: true, book: 'live',
  };
  if (!ctx || !(ctx.total > 0)) return { ...empty, notes: ['Portfolio figures are not available right now, so the size cannot be checked. Try again shortly.'] };
  const m = (n: number) => money0(n, ctx.currency);
  const pos = fit.positionPct !== null ? ctx.total * fit.positionPct : null;
  const existing = ctx.holdings.filter((h) => h.ticker.toUpperCase() === t);
  const existingValue = existing.reduce((a, h) => a + h.value, 0);
  const directOverlap: Holding[] = existing.map((h) => ({
    id: `live-${h.ticker}`, name: h.ticker, ticker: h.ticker, kind: 'direct', sleeve: 'core', value: h.value, sector: '', lookThrough: {}, note: '',
  }));
  const breaches: string[] = [];
  const notes: string[] = [];
  const pc = (n: number) => `${(n * 100).toFixed(1)}%`;
  const shareAfter = pos !== null ? (existingValue + pos) / ctx.total : null;
  const cashAfter = pos !== null ? ctx.cash - pos : null;
  const cashFloor = ctx.rules.cashFloor * ctx.total;
  if (shareAfter !== null && shareAfter > ctx.rules.maxSingle + 1e-9)
    breaches.push(`${t} would be ${pc(shareAfter)} of the portfolio, above the ${pc(ctx.rules.maxSingle)} cap at purchase.`);
  if (pos !== null && pos > 0 && pos < ctx.rules.minTrade) breaches.push(`${m(pos)} is below the ${m(ctx.rules.minTrade)} smallest trade.`);
  if (cashAfter !== null && cashAfter < cashFloor)
    notes.push(`Paid from cash, the account would fall to ${m(Math.max(cashAfter, 0))}, below the ${pc(ctx.rules.cashFloor)} floor (${m(cashFloor)}). Name a sale or new money as the funding source.`);
  return {
    ...empty,
    positionValue: pos,
    directOverlap,
    totalExposurePct: shareAfter ?? existingValue / ctx.total,
    bearImpactPct: fit.positionPct !== null && bearLossPct !== null ? fit.positionPct * bearLossPct : null,
    stressImpactPct: fit.positionPct !== null ? -fit.positionPct * stressDrawdown : null,
    empty: false,
    notes,
    breaches,
    live: { currency: ctx.currency, total: ctx.total, cash: ctx.cash, cashAfter, cashFloor, shareAfter },
  };
}

// ------------------------------------------------------------------ readiness

export interface Gap {
  where: string;
  anchor: string;
  message: string;
  severity: 'material' | 'minor';
}

export type Status =
  | { code: 'unsupported'; label: string }
  | { code: 'gaps'; label: string }
  | { code: 'ready'; label: string }
  | { code: 'decided'; label: string };

export function isAnswered(a: Answer | undefined) {
  return !!a && a.text.trim().length > 0 && a.origin !== 'ai';
}

export function gaps(d: Draft, an: Analysis, fit?: FitAnalysis): Gap[] {
  const out: Gap[] = [];
  for (const q of QUESTIONS) {
    for (const f of q.fields) {
      const a = d.answers[f.id];
      if (f.id === 'watchConditions' && d.decision.choice === 'watch' && !isAnswered(a)) {
        out.push({ where: `${q.n}. ${q.short}`, anchor: `q-${q.id}`, message: `${f.label} - required for a Watch decision.`, severity: 'material' });
        continue;
      }
      if (!f.required) continue;
      if (a?.origin === 'ai' && a.text.trim())
        out.push({ where: `${q.n}. ${q.short}`, anchor: `q-${q.id}`, message: `${f.label} - AI draft not yet reviewed.`, severity: 'material' });
      else if (!isAnswered(a)) out.push({ where: `${q.n}. ${q.short}`, anchor: `q-${q.id}`, message: `${f.label} - not answered.`, severity: 'material' });
    }
  }
  const r = d.assumptions.reviewed;
  if (!r.earnings) out.push({ where: 'Worksheet', anchor: 'w-earnings', message: 'Earnings adjustments not reviewed (accept or reject each proposal).', severity: 'material' });
  const fin = d.dataset.route.financial;
  const finWord = fin === 'bank' ? 'Bank' : 'Insurer';
  if (!r.cashFlow) out.push({ where: 'Worksheet', anchor: 'w-cash', message: fin ? `${finWord} figures not reviewed.` : 'Cash-flow basis not reviewed.', severity: 'material' });
  if (!r.scenarios) out.push({ where: 'Worksheet', anchor: 'w-valuation', message: 'Bear/base/bull assumptions are still defaults.', severity: 'material' });
  if (!r.dcf) out.push({ where: 'Worksheet', anchor: fin ? 'w-dcf' : 'w-valuation', message: fin ? 'Price-to-book assumptions are still defaults.' : 'DCF assumptions are still defaults.', severity: fin ? 'material' : 'minor' });
  if (d.assumptions.adjustments.some((x) => x.status === 'proposed'))
    out.push({ where: 'Worksheet', anchor: 'w-earnings', message: 'Proposed earnings adjustments awaiting a decision.', severity: 'minor' });
  if (!an.price.ok) out.push({ where: 'Data', anchor: 'top', message: 'No current price.', severity: 'material' });
  if (!d.assumptions.entryPrice) out.push({ where: '4. Price', anchor: 'w-valuation', message: 'No proposed entry price.', severity: 'material' });
  const live = bookOf(d.fit) === 'live';
  if (live ? !d.fit.bucket : !d.fit.sleeve) out.push({ where: '6. Fit', anchor: 'q-fit', message: live ? 'No bucket chosen.' : 'No sleeve chosen.', severity: 'material' });
  if (d.fit.positionPct === null) out.push({ where: '6. Fit', anchor: 'q-fit', message: 'No proposed position size.', severity: 'material' });
  if (!d.decision.choice) out.push({ where: '7. Decision', anchor: 'q-decision', message: 'No Buy / Watch / Pass selected.', severity: 'material' });
  if (d.decision.choice === 'buy' && (d.decision.entryHigh === null || d.decision.sizePct === null))
    out.push({ where: '7. Decision', anchor: 'q-decision', message: 'Buy needs an entry price or range and a size.', severity: 'material' });
  if (d.decision.choice === 'buy' && !(d.decision.fundingSource ?? '').trim())
    out.push({ where: '7. Decision', anchor: 'q-decision', message: 'Buy needs a funding source.', severity: 'material' });
  if (fit) {
    for (const b of fit.breaches) out.push({ where: '6. Fit', anchor: 'q-fit', message: `${fit.book === 'live' ? 'Portfolio rule' : 'Plan limit'}: ${b}`, severity: 'material' });
    if (!fit.limitsSet) out.push({ where: '6. Fit', anchor: 'q-fit', message: 'Plan limits are not set in the plan settings, so size cannot be checked against them.', severity: 'minor' });
  }
  if (!d.decision.owner) out.push({ where: '7. Decision', anchor: 'q-decision', message: 'No monitoring owner.', severity: 'material' });
  if (!d.decision.nextReview) out.push({ where: '7. Decision', anchor: 'q-decision', message: 'No next review date.', severity: 'material' });
  for (const f of d.dataset.flags.filter((x) => x.severity === 'material'))
    out.push({ where: 'Data', anchor: 'w-sources', message: `Data caveat to address in the write-up: ${f.message.split('. ')[0]}.`, severity: 'minor' });
  return out;
}

export function statusOf(d: Draft, an: Analysis, recorded?: { choice: string; agreedBy: string[]; version: number } | null, fit?: FitAnalysis): Status {
  if (!d.dataset.route.supported) return { code: 'unsupported', label: `Not supported in this release - ${d.dataset.route.label}` };
  if (recorded) return { code: 'decided', label: `${recorded.choice.toUpperCase()} recorded in v${recorded.version} - agreed by ${recorded.agreedBy.join(', ')}` };
  const material = gaps(d, an, fit).filter((g) => g.severity === 'material').length;
  return material ? { code: 'gaps', label: `Material gaps outstanding (${material})` } : { code: 'ready', label: 'Ready for discussion' };
}
