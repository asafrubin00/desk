import 'server-only';
import { canonTicker } from '../ticker';

// Assessment persistence.
//
// Reported data (the dataset) is only ever written by the server from the providers:
// a client save carries our inputs - assumptions, answers, fit and decision - and the
// stored dataset is kept. Versions are built from the stored draft, not from whatever
// the browser sends, and are append-only in the database.

import { analyse, defaultAssumptions } from '../calc/analysis';
import { bookOf, DEFAULT_PORTFOLIO, DRAFT_SCHEMA, fitAnalysis, statusOf, type Draft, type FitContext, type PortfolioSettings } from '../assessment';
import { fitContext } from './books';
import { audit, q } from './db';
import { buildDataset } from './build';
import { datasetFromAnnualReport } from './annual-report/dataset';
import { crossChecks } from './annual-report/read';
import { AR_FIELDS, arFieldOf, type ArExtraction, type ArListing } from '../annual-report';
import type { User } from './session';
import type { Dataset } from '../dataset';

export interface AssessmentRow {
  id: string;
  ticker: string;
  company: string;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  draft: Draft;
  draft_revision: number;
}

export interface VersionSummary {
  id: string;
  version_no: number;
  saved_at: string;
  saved_by: string;
  note: string | null;
  decision: string | null;
  signoffs: { member: string; email: string; stance: string; comment: string | null; recorded_at: string }[];
}

/** Bear-case total return at the entry price (or current price), for the portfolio-impact figure. */
export function bearLossAtEntry(draft: Draft, an: ReturnType<typeof analyse>): number | null {
  const bear = an.scenarios.cases.bear;
  const entry = draft.assumptions.entryPrice ?? (an.price.ok ? an.price.value.value : null);
  if (!bear.exitPrice.ok || !bear.dividends.ok || !entry) return null;
  return (bear.exitPrice.value + bear.dividends.value) / entry - 1;
}

export interface VersionSnapshot {
  draft: Draft;
  portfolio: PortfolioSettings;
  /** Live portfolio figures at save time, for an assessment sized for the live portfolio. */
  live?: FitContext | null;
  status: string;
  savedFromRevision: number;
}

const iso = (d: unknown) => new Date(d as string).toISOString();

/** Ticker as stored; see canonTicker. */
export const normTicker = (t: string) => canonTicker(t);

/** The open (not removed) assessment for a ticker, if there is one. Most recently edited first. */
export async function openAssessmentFor(ticker: string): Promise<string | null> {
  const want = canonTicker(ticker);
  const rows = await q<{ id: string; ticker: string }>(`SELECT id, ticker FROM assessments WHERE NOT archived ORDER BY updated_at DESC`);
  return rows.find((r) => canonTicker(r.ticker) === want)?.id ?? null;
}

export async function listRemovedAssessments() {
  const rows = await q<{ id: string; ticker: string; company: string; updated_at: string; updated_by: string }>(
    `SELECT id, ticker, company, updated_at, updated_by FROM assessments WHERE archived ORDER BY updated_at DESC`,
  );
  return rows.map((r) => ({ ...r, updated_at: iso(r.updated_at) }));
}

export async function listAssessments() {
  const rows = await q<{
    id: string; ticker: string; company: string; updated_at: string; updated_by: string; created_by: string;
    choice: string | null; route_supported: boolean; versions: number; last_decision: string | null; last_saved: string | null;
  }>(`
    SELECT a.id, a.ticker, a.company, a.updated_at, a.updated_by, a.created_by,
           a.draft->'decision'->>'choice' AS choice,
           (a.draft->'dataset'->'route'->>'supported')::boolean AS route_supported,
           (SELECT count(*)::int FROM assessment_versions v WHERE v.assessment_id = a.id) AS versions,
           (SELECT v.decision FROM assessment_versions v WHERE v.assessment_id = a.id ORDER BY v.version_no DESC LIMIT 1) AS last_decision,
           (SELECT v.saved_at FROM assessment_versions v WHERE v.assessment_id = a.id ORDER BY v.version_no DESC LIMIT 1) AS last_saved
    FROM assessments a WHERE NOT a.archived ORDER BY a.updated_at DESC`);
  return rows.map((r) => ({ ...r, updated_at: iso(r.updated_at), last_saved: r.last_saved ? iso(r.last_saved) : null }));
}

function newDraft(dataset: Dataset): Draft {
  return {
    schema: DRAFT_SCHEMA,
    dataset,
    assumptions: defaultAssumptions(dataset),
    answers: {},
    fit: { sleeve: null, positionPct: null },
    decision: { choice: null, entryLow: null, entryHigh: null, sizePct: null, fundingSource: '', owner: '', nextReview: '' },
  };
}

export async function createAssessment(ticker: string, user: User): Promise<string> {
  const dataset = await buildDataset(ticker, { refresh: true });
  const id = crypto.randomUUID();
  await q(
    `INSERT INTO assessments (id, ticker, company, created_by, updated_by, draft) VALUES ($1, $2, $3, $4, $4, $5)`,
    [id, dataset.identity.ticker, dataset.identity.name, user.email, JSON.stringify(newDraft(dataset))],
  );
  await audit(user.email, 'assessment.create', id, { ticker: dataset.identity.ticker, route: dataset.route.route });
  return id;
}

/** Applies the reader's corrections to the figures read from a report. */
export function applyArEdits(ex: ArExtraction, edits: { field: string; periodEnd: string; value: number | null }[], userEmail: string): ArExtraction {
  let figures = [...ex.figures];
  const years = [...ex.years];
  for (const e of edits) {
    if (!arFieldOf(e.field)) continue;
    const i = figures.findIndex((f) => f.field === e.field && f.periodEnd === e.periodEnd);
    if (e.value === null) {
      if (i >= 0) figures = figures.filter((_, j) => j !== i);
      continue;
    }
    if (i >= 0 && figures[i].status !== 'unverified' && figures[i].value === e.value) continue;
    const manual = { field: e.field, periodEnd: e.periodEnd, printed: String(e.value), multiplier: 1, page: i >= 0 ? figures[i].page : 0, quote: `Entered by ${userEmail.split('@')[0]}`, value: e.value, status: 'manual' as const };
    if (i >= 0) figures[i] = manual;
    else figures.push(manual);
    if (!years.some((y) => y.periodEnd === e.periodEnd)) {
      const d = new Date(`${e.periodEnd}T00:00:00Z`);
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      d.setUTCDate(d.getUTCDate() + 1);
      years.push({ periodStart: d.toISOString().slice(0, 10), periodEnd: e.periodEnd });
    }
  }
  years.sort((a, b) => b.periodEnd.localeCompare(a.periodEnd));
  const modelChecks = ex.checks.filter((c) => !/Check the units/.test(c));
  return { ...ex, figures, years, checks: [...modelChecks, ...crossChecks(figures, years)] };
}

/**
 * An assessment from an uploaded annual report. If the listing already has an open
 * assessment read from a report, its figures are replaced (a newer report) and the
 * written answers kept.
 */
export async function createFromAnnualReport(
  read: ArExtraction,
  edits: { field: string; periodEnd: string; value: number | null }[],
  listing: ArListing,
  user: User,
): Promise<{ id: string; updated: boolean }> {
  const ex = applyArEdits(read, edits, user.email);
  const missing = AR_FIELDS.filter((f) => f.essential && !ex.figures.some((x) => x.field === f.key && x.status !== 'unverified' && x.periodEnd === ex.years[0]?.periodEnd));
  if (missing.some((f) => f.key === 'revenue' || f.key === 'netIncome')) throw new Error('Revenue and profit for the latest year are needed. Enter them before creating the assessment.');
  const dataset = await datasetFromAnnualReport(ex, listing);
  const existing = await openAssessmentFor(listing.symbol);
  if (existing) {
    const rows = await q<{ draft: Draft }>('SELECT draft FROM assessments WHERE id = $1', [existing]);
    if (!rows[0]?.draft.dataset.origin) throw new Error(`${listing.symbol} already has an assessment built from SEC filings.`);
    const draft: Draft = { ...rows[0].draft, dataset };
    await q(`UPDATE assessments SET draft = $1, company = $2, draft_revision = draft_revision + 1, updated_at = now(), updated_by = $3 WHERE id = $4`, [
      JSON.stringify(draft), ex.company, user.email, existing,
    ]);
    await audit(user.email, 'assessment.annual-report-update', existing, { listing: listing.symbol, years: ex.years.map((y) => y.periodEnd), files: ex.files.map((f) => f.name) });
    return { id: existing, updated: true };
  }
  const id = crypto.randomUUID();
  await q(`INSERT INTO assessments (id, ticker, company, created_by, updated_by, draft) VALUES ($1, $2, $3, $4, $4, $5)`, [
    id, normTicker(listing.symbol), ex.company, user.email, JSON.stringify(newDraft(dataset)),
  ]);
  await audit(user.email, 'assessment.create', id, { ticker: listing.symbol, route: 'annual-report', files: ex.files.map((f) => f.name), manual: ex.figures.filter((f) => f.status === 'manual').length });
  return { id, updated: false };
}

export async function getAssessment(id: string): Promise<{ row: AssessmentRow; versions: VersionSummary[] } | null> {
  const rows = await q<AssessmentRow>('SELECT * FROM assessments WHERE id = $1', [id]);
  if (!rows[0]) return null;
  const row = { ...rows[0], created_at: iso(rows[0].created_at), updated_at: iso(rows[0].updated_at) };
  const versions = await q<Omit<VersionSummary, 'signoffs'>>(
    'SELECT id, version_no, saved_at, saved_by, note, decision FROM assessment_versions WHERE assessment_id = $1 ORDER BY version_no DESC',
    [id],
  );
  const signoffs = versions.length
    ? await q<{ version_id: string; member: string; email: string; stance: string; comment: string | null; recorded_at: string }>(
        `SELECT version_id, member, email, stance, comment, recorded_at FROM signoffs
         WHERE version_id = ANY($1::text[]) ORDER BY recorded_at`,
        [versions.map((v) => v.id)],
      )
    : [];
  return {
    row,
    versions: versions.map((v) => ({
      ...v,
      saved_at: iso(v.saved_at),
      signoffs: signoffs
        .filter((s) => s.version_id === v.id)
        .map((s) => ({ member: s.member, email: s.email, stance: s.stance, comment: s.comment, recorded_at: iso(s.recorded_at) })),
    })),
  };
}

export type EditableDraft = Pick<Draft, 'assumptions' | 'answers' | 'fit' | 'decision'>;

export class Conflict extends Error {
  constructor(public readonly current: { revision: number; updatedBy: string; updatedAt: string }) {
    super('The assessment was changed by someone else since you loaded it.');
  }
}

export async function saveDraft(id: string, edit: EditableDraft, revision: number, user: User): Promise<number> {
  const rows = await q<{ draft: Draft; draft_revision: number; updated_by: string; updated_at: string }>(
    'SELECT draft, draft_revision, updated_by, updated_at FROM assessments WHERE id = $1',
    [id],
  );
  if (!rows[0]) throw new Error('Assessment not found.');
  if (rows[0].draft_revision !== revision) {
    throw new Conflict({ revision: rows[0].draft_revision, updatedBy: rows[0].updated_by, updatedAt: iso(rows[0].updated_at) });
  }
  const draft: Draft = { ...rows[0].draft, assumptions: edit.assumptions, answers: edit.answers, fit: edit.fit, decision: edit.decision };
  const updated = await q<{ draft_revision: number }>(
    `UPDATE assessments SET draft = $1, draft_revision = draft_revision + 1, updated_at = now(), updated_by = $2
     WHERE id = $3 AND draft_revision = $4 RETURNING draft_revision`,
    [JSON.stringify(draft), user.email, id, revision],
  );
  if (!updated[0]) throw new Conflict({ revision: -1, updatedBy: 'unknown', updatedAt: new Date().toISOString() });
  return updated[0].draft_revision;
}

/** Re-read filings and price into the working draft. Saved versions keep their data. */
export async function refreshData(id: string, user: User) {
  const rows = await q<{ ticker: string; draft: Draft }>('SELECT ticker, draft FROM assessments WHERE id = $1', [id]);
  if (!rows[0]) throw new Error('Assessment not found.');
  const origin = rows[0].draft.dataset.origin;
  // Figures read from an annual report stay as confirmed; only the price is refreshed.
  const dataset = origin ? await datasetFromAnnualReport(origin.extraction, origin.listing) : await buildDataset(rows[0].ticker, { refresh: true });
  const draft: Draft = { ...rows[0].draft, dataset };
  await q(
    `UPDATE assessments SET draft = $1, draft_revision = draft_revision + 1, updated_at = now(), updated_by = $2 WHERE id = $3`,
    [JSON.stringify(draft), user.email, id],
  );
  await audit(user.email, 'assessment.refresh-data', id, { price: dataset.price.price, priceAsOf: dataset.price.asOf, latestFiling: dataset.latestFiling?.accn });
}

export async function saveVersion(id: string, note: string, user: User): Promise<number> {
  const rows = await q<{ draft: Draft; draft_revision: number }>('SELECT draft, draft_revision FROM assessments WHERE id = $1', [id]);
  if (!rows[0]) throw new Error('Assessment not found.');
  const draft = rows[0].draft;
  const portfolio = await getPortfolio();
  const live = bookOf(draft.fit) === 'live' ? await fitContext() : null;
  const an = analyse(draft.dataset, draft.assumptions);
  const status = statusOf(draft, an, null, fitAnalysis(portfolio, draft.fit, draft.dataset.identity.ticker, draft.dataset.identity.sicDescription ?? '', bearLossAtEntry(draft, an), live)).label;
  const snapshot: VersionSnapshot = { draft, portfolio, live, status, savedFromRevision: rows[0].draft_revision };
  // version_no from max+1; the unique constraint rejects a concurrent duplicate.
  const inserted = await q<{ version_no: number }>(
    `INSERT INTO assessment_versions (id, assessment_id, version_no, saved_by, note, decision, snapshot)
     SELECT $1, $2, COALESCE(MAX(version_no), 0) + 1, $3, $4, $5, $6 FROM assessment_versions WHERE assessment_id = $2
     RETURNING version_no`,
    [crypto.randomUUID(), id, user.email, note || null, draft.decision.choice, JSON.stringify(snapshot)],
  );
  await audit(user.email, 'version.save', id, { version: inserted[0].version_no, decision: draft.decision.choice });
  return inserted[0].version_no;
}

export async function getVersion(id: string, versionNo: number) {
  const rows = await q<{ id: string; version_no: number; saved_at: string; saved_by: string; note: string | null; decision: string | null; snapshot: VersionSnapshot }>(
    'SELECT id, version_no, saved_at, saved_by, note, decision, snapshot FROM assessment_versions WHERE assessment_id = $1 AND version_no = $2',
    [id, versionNo],
  );
  if (!rows[0]) return null;
  const signoffs = await q<{ member: string; email: string; stance: string; comment: string | null; recorded_at: string }>(
    'SELECT member, email, stance, comment, recorded_at FROM signoffs WHERE version_id = $1 ORDER BY recorded_at',
    [rows[0].id],
  );
  return { ...rows[0], saved_at: iso(rows[0].saved_at), signoffs: signoffs.map((s) => ({ ...s, recorded_at: iso(s.recorded_at) })) };
}

/** A person records their own position on a specific saved version. */
export async function recordSignoff(versionId: string, stance: 'agree' | 'disagree' | 'abstain', comment: string, user: User) {
  const portfolio = await getPortfolio();
  // With no decision-makers listed, whoever is signed in (the owner) records for themselves.
  const member = portfolio.members.length
    ? portfolio.members.find((m) => m.email && m.email.toLowerCase() === user.email.toLowerCase())
    : { name: user.name, email: user.email };
  if (!member) throw new Error(`${user.email} is not listed as a decision-maker in the plan settings, so cannot record agreement.`);
  const v = await q<{ assessment_id: string; version_no: number }>('SELECT assessment_id, version_no FROM assessment_versions WHERE id = $1', [versionId]);
  if (!v[0]) throw new Error('Version not found.');
  await q('INSERT INTO signoffs (id, version_id, member, email, stance, comment) VALUES ($1, $2, $3, $4, $5, $6)', [
    crypto.randomUUID(), versionId, member.name, user.email, stance, comment || null,
  ]);
  await audit(user.email, 'signoff.record', v[0].assessment_id, { version: v[0].version_no, stance });
}

/** Latest position per member on a version (later entries supersede earlier ones). */
export function latestStances(signoffs: VersionSummary['signoffs']) {
  const m = new Map<string, VersionSummary['signoffs'][number]>();
  for (const s of signoffs) m.set(s.member, s);
  return [...m.values()];
}

export async function recordedDecision(versions: VersionSummary[], members: PortfolioSettings['members']) {
  for (const v of versions) {
    if (!v.decision) continue;
    const stances = latestStances(v.signoffs);
    const agreed = stances.filter((s) => s.stance === 'agree').map((s) => s.member);
    if (!members.length || members.every((m) => agreed.includes(m.name))) return { choice: v.decision, agreedBy: agreed, version: v.version_no };
  }
  return null;
}

export async function getPortfolio(): Promise<PortfolioSettings> {
  const rows = await q<{ value: PortfolioSettings }>("SELECT value FROM settings WHERE key = 'portfolio'");
  if (!rows[0]) return DEFAULT_PORTFOLIO;
  // Settings saved before a field existed take its default rather than failing.
  const saved = { ...DEFAULT_PORTFOLIO, ...rows[0].value, limits: { ...DEFAULT_PORTFOLIO.limits, ...(rows[0].value.limits ?? {}) } };
  return { ...saved, members: migrateMembers(saved.members) };
}

export function migrateMembers(members: PortfolioSettings['members']): PortfolioSettings['members'] {
  return members ?? [];
}

export async function savePortfolio(p: PortfolioSettings, user: User) {
  await q(
    `INSERT INTO settings (key, value, updated_by) VALUES ('portfolio', $1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [JSON.stringify(p), user.email],
  );
  await audit(user.email, 'portfolio.save', null, { holdings: p.holdings.length, targets: p.targets, totalSize: p.totalSize });
}
