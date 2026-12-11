import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { CompanyFacts } from '@/lib/server/xbrl';
import type { Submissions } from '@/lib/server/sec';
import type { Draft } from '@/lib/assessment';

// Each run uses a fresh embedded Postgres in a temp directory.
process.env.PGLITE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-test-'));

const owner = { email: 'owner@example.com', name: 'Alex' };
const outsider = { email: 'someone@example.com', name: 'Someone' };

let mod: typeof import('@/lib/server/assessments');
let db: typeof import('@/lib/server/db');
let id: string;
let draft: Draft;

beforeAll(async () => {
  mod = await import('@/lib/server/assessments');
  db = await import('@/lib/server/db');
  const { assembleDataset } = await import('@/lib/server/build');
  const { defaultAssumptions } = await import('@/lib/calc/analysis');
  const facts = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/MSFT.facts.json'), 'utf8')) as CompanyFacts;
  const subs = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/MSFT.submissions.json'), 'utf8')) as Submissions;
  const dataset = assembleDataset({
    ticker: 'MSFT', match: { name: 'MICROSOFT CORP', ticker: 'MSFT' }, cik: 789019, subs, facts,
    price: { price: 516.17, currency: 'USD', asOf: '2026-09-25T20:00:00Z', provider: 'test', providerNote: '', exchange: 'NasdaqGS', stale: false, staleReason: null, fetchedAt: '2026-09-27T00:00:00Z', error: null, splits: [] },
  });
  draft = {
    schema: 1, dataset, assumptions: defaultAssumptions(dataset), answers: {},
    fit: { sleeve: null, positionPct: null },
    decision: { choice: null, entryLow: null, entryHigh: null, sizePct: null, owner: '', nextReview: '' },
  };
  id = crypto.randomUUID();
  await db.q('INSERT INTO assessments (id, ticker, company, created_by, updated_by, draft) VALUES ($1, $2, $3, $4, $4, $5)', [id, 'MSFT', 'MICROSOFT CORP', owner.email, JSON.stringify(draft)]);
});

const edit = (thesis: string) => ({
  assumptions: draft.assumptions,
  answers: { thesis: { text: thesis, origin: 'human' as const } },
  fit: draft.fit,
  decision: { ...draft.decision, choice: 'watch' as const },
});

describe('Drafts', () => {
  it('saves with the current revision and rejects a stale one', async () => {
    const r2 = await mod.saveDraft(id, edit('first'), 1, owner);
    expect(r2).toBe(2);
    await expect(mod.saveDraft(id, edit('stale write'), 1, owner)).rejects.toBeInstanceOf(mod.Conflict);
    const a = await mod.getAssessment(id);
    expect(a!.row.draft.answers.thesis.text).toBe('first');
  });

  it('never takes reported data from the client', async () => {
    const tampered = { ...edit('second'), dataset: { ...draft.dataset, price: { ...draft.dataset.price, price: 1 } } };
    await mod.saveDraft(id, tampered as never, 2, owner);
    const a = await mod.getAssessment(id);
    expect(a!.row.draft.dataset.price.price).toBe(516.17);
  });
});

describe('Saved versions', () => {
  it('freeze the reasoning at the time of saving', async () => {
    const v = await mod.saveVersion(id, 'for discussion', owner);
    expect(v).toBe(1);
    await mod.saveDraft(id, edit('changed afterwards'), 3, owner);
    const saved = await mod.getVersion(id, 1);
    expect(saved!.snapshot.draft.answers.thesis.text).toBe('second');
    expect(saved!.decision).toBe('watch');
    expect(saved!.snapshot.portfolio.targets.core).toBe(0.5);
  });

  it('cannot be updated or deleted, even directly in the database', async () => {
    await expect(db.q("UPDATE assessment_versions SET note = 'rewritten' WHERE assessment_id = $1", [id])).rejects.toThrow(/append-only/);
    await expect(db.q('DELETE FROM assessment_versions WHERE assessment_id = $1', [id])).rejects.toThrow(/append-only/);
    await expect(db.q('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
  });

  it('numbers versions sequentially', async () => {
    expect(await mod.saveVersion(id, '', owner)).toBe(2);
  });
});

describe('Agreement', () => {
  it('only a listed decision-maker can record agreement, for themselves', async () => {
    const v1 = (await mod.getVersion(id, 1))!;
    const { DEFAULT_PORTFOLIO } = await import('@/lib/assessment');
    await mod.savePortfolio({ ...DEFAULT_PORTFOLIO, members: [{ name: 'Alex', email: owner.email }] }, owner);
    await mod.recordSignoff(v1.id, 'agree', '', owner);
    await expect(mod.recordSignoff(v1.id, 'agree', '', outsider)).rejects.toThrow(/not listed/);
    const after = await mod.getVersion(id, 1);
    expect(after!.signoffs).toHaveLength(1);
    expect(after!.signoffs[0].member).toBe('Alex');
    await expect(db.q('UPDATE signoffs SET stance = $1', ['disagree'])).rejects.toThrow(/append-only/);
  });

  it('a decision is recorded only when every decision-maker agrees', async () => {
    const a = (await mod.getAssessment(id))!;
    const members = [{ name: 'Alex', email: owner.email }, { name: 'Sam', email: 'r@example.com' }, { name: 'Jo', email: 'b@example.com' }];
    expect(await mod.recordedDecision(a.versions, members)).toBeNull();
    expect(await mod.recordedDecision(a.versions, [members[0]])).toMatchObject({ choice: 'watch', version: 1 });
  });

  it('writes an audit trail', async () => {
    const rows = await db.q<{ action: string }>('SELECT action FROM audit_log WHERE assessment_id = $1 ORDER BY at', [id]);
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['version.save', 'signoff.record']));
  });
});

describe('one open assessment per company', () => {
  it('finds the open assessment by ticker, in any spelling, and ignores removed ones', async () => {
    expect(await mod.openAssessmentFor('msft')).toBe(id);
    const brk = crypto.randomUUID();
    await db.q('INSERT INTO assessments (id, ticker, company, created_by, updated_by, draft) VALUES ($1, $2, $3, $4, $4, $5)', [brk, 'BRK.B', 'BERKSHIRE', owner.email, JSON.stringify(draft)]);
    expect(await mod.openAssessmentFor('BRK-B')).toBe(brk);
    expect(mod.normTicker('BA.-GB')).toBe('BA.-GB');
    expect(mod.normTicker('brk/b')).toBe('BRK.B');
    expect(mod.normTicker('fsr-za')).toBe('FSR-ZA');
    expect(mod.normTicker('BF-B')).toBe('BF.B');
    await db.q('UPDATE assessments SET archived = true WHERE id = $1', [brk]);
    expect(await mod.openAssessmentFor('BRK.B')).toBeNull();
    expect((await mod.listRemovedAssessments()).map((r) => r.id)).toContain(brk);
  });
});
