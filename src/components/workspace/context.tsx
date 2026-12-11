'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { analyse, type Analysis, type Assumptions } from '@/lib/calc/analysis';
import { fitAnalysis, type Answer, type Decision, type Draft, type Fit, type FitAnalysis, type FitContext, type PortfolioSettings } from '@/lib/assessment';
import type { Dataset } from '@/lib/dataset';

export interface VersionSummary {
  id: string;
  version_no: number;
  saved_at: string;
  saved_by: string;
  note: string | null;
  decision: string | null;
  signoffs: { member: string; email: string; stance: string; comment: string | null; recorded_at: string }[];
}

export interface WorkspaceInit {
  id: string;
  revision: number;
  updatedAt: string;
  updatedBy: string;
  createdBy: string;
  draft: Draft;
  versions: VersionSummary[];
  portfolio: PortfolioSettings;
  /** Live portfolio figures, for assessments sized for it. Null if unavailable. */
  live: FitContext | null;
  user: { email: string; name: string };
  aiConfigured: boolean;
}

type Edit = Pick<Draft, 'assumptions' | 'answers' | 'fit' | 'decision'>;
type SaveState = 'saved' | 'saving' | 'unsaved' | 'conflict' | 'error';

interface Ctx {
  id: string;
  ds: Dataset;
  edit: Edit;
  an: Analysis;
  fit: FitAnalysis;
  portfolio: PortfolioSettings;
  live: FitContext | null;
  versions: VersionSummary[];
  user: WorkspaceInit['user'];
  aiConfigured: boolean;
  save: { state: SaveState; message: string | null; revision: number; lastSavedAt: string | null };
  setA: (patch: Partial<Assumptions>) => void;
  setAnswer: (id: string, a: Answer | null) => void;
  setAnswers: (fn: (prev: Record<string, Answer>) => Record<string, Answer>) => void;
  setFit: (patch: Partial<Fit>) => void;
  setDecision: (patch: Partial<Decision>) => void;
  flush: () => Promise<boolean>;
}

const WorkspaceContext = createContext<Ctx | null>(null);

export function useWs() {
  const c = useContext(WorkspaceContext);
  if (!c) throw new Error('Workspace context missing');
  return c;
}

export function WorkspaceProvider({ init, children }: { init: WorkspaceInit; children: ReactNode }) {
  const ds = init.draft.dataset;
  const [edit, setEdit] = useState<Edit>({
    assumptions: init.draft.assumptions,
    answers: init.draft.answers,
    fit: init.draft.fit,
    decision: init.draft.decision,
  });
  const [save, setSave] = useState<Ctx['save']>({ state: 'saved', message: null, revision: init.revision, lastSavedAt: init.updatedAt });
  const revisionRef = useRef(init.revision);
  const dirty = useRef(false);
  const latest = useRef(edit);
  latest.current = edit;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);

  const doSave = useCallback(async (): Promise<boolean> => {
    if (!dirty.current) return true;
    if (inFlight.current) await inFlight.current;
    dirty.current = false;
    setSave((s) => ({ ...s, state: 'saving' }));
    const p = (async () => {
      try {
        const res = await fetch(`/api/assessments/${init.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: revisionRef.current, ...latest.current }),
        });
        const json = await res.json();
        if (res.status === 409) {
          setSave((s) => ({
            ...s,
            state: 'conflict',
            message: `Changed by ${json.current?.updatedBy ?? 'someone else'} at ${new Date(json.current?.updatedAt ?? Date.now()).toLocaleTimeString('en-GB')}. Your latest edits are not saved. Reload to see their version.`,
          }));
          return false;
        }
        if (!res.ok) throw new Error(json.error ?? `Save failed (${res.status})`);
        revisionRef.current = json.revision;
        setSave({ state: dirty.current ? 'unsaved' : 'saved', message: null, revision: json.revision, lastSavedAt: new Date().toISOString() });
        return true;
      } catch (err) {
        dirty.current = true;
        setSave((s) => ({ ...s, state: 'error', message: (err as Error).message }));
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = p;
    return p;
  }, [init.id]);

  const touch = useCallback(() => {
    dirty.current = true;
    setSave((s) => (s.state === 'conflict' ? s : { ...s, state: 'unsaved' }));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void doSave(), 1200);
  }, [doSave]);

  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);

  const an = useMemo(() => analyse(ds, edit.assumptions), [ds, edit.assumptions]);
  const bearLoss = useMemo(() => {
    const bear = an.scenarios.cases.bear;
    const entry = edit.assumptions.entryPrice ?? (an.price.ok ? an.price.value.value : null);
    if (!bear.exitPrice.ok || !bear.dividends.ok || !entry) return null;
    return (bear.exitPrice.value + bear.dividends.value) / entry - 1;
  }, [an, edit.assumptions.entryPrice]);
  const fit = useMemo(
    () => fitAnalysis(init.portfolio, edit.fit, ds.identity.ticker, ds.identity.sicDescription ?? '', bearLoss, init.live),
    [init.portfolio, init.live, edit.fit, ds.identity, bearLoss],
  );

  const value: Ctx = {
    id: init.id,
    ds,
    edit,
    an,
    fit,
    portfolio: init.portfolio,
    live: init.live,
    versions: init.versions,
    user: init.user,
    aiConfigured: init.aiConfigured,
    save,
    setA: (patch) => {
      setEdit((e) => ({ ...e, assumptions: { ...e.assumptions, ...patch } }));
      touch();
    },
    setAnswer: (id, a) => {
      setEdit((e) => {
        const answers = { ...e.answers };
        if (a) answers[id] = { ...a, updatedBy: a.origin === 'ai' ? a.updatedBy : init.user.email, updatedAt: new Date().toISOString() };
        else delete answers[id];
        return { ...e, answers };
      });
      touch();
    },
    setAnswers: (fn) => {
      setEdit((e) => ({ ...e, answers: fn(e.answers) }));
      touch();
    },
    setFit: (patch) => {
      setEdit((e) => ({ ...e, fit: { ...e.fit, ...patch } }));
      touch();
    },
    setDecision: (patch) => {
      setEdit((e) => ({ ...e, decision: { ...e.decision, ...patch } }));
      touch();
    },
    flush: async () => {
      if (timer.current) clearTimeout(timer.current);
      return doSave();
    },
  };
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
