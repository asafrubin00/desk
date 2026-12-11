// A results plan: what to look for when a company reports, and what we'll do about it.
// "Look for A, B and C. If A, buy. If B, discuss selling. Otherwise hold."

export interface PlanRule {
  /** What we'll do: Buy, Hold, Trim, Sell, Discuss selling, or anything else. */
  action: string;
  when: string;
}

export interface ResultsPlan {
  lookFor: string[];
  rules: PlanRule[];
  note: string;
  updatedBy: string | null;
  updatedAt: string | null;
  /** True when nobody has saved a plan yet and this one was started from our holding notes. */
  draft: boolean;
}

export const PLAN_ACTIONS = ['Buy', 'Hold', 'Trim', 'Sell', 'Discuss selling', 'Review'] as const;

/** Plans agreed in meetings, used until someone saves an edited one. */
/** Plans agreed outside the Desk, written in by hand. Empty: plans are made on each company page. */
export const AGREED: Record<string, Omit<ResultsPlan, 'updatedBy' | 'updatedAt' | 'draft'> & { agreed: string }> = {};

/** Tone for an action label. */
export function actionTone(action: string): 'good' | 'bad' | 'caution' | 'plain' {
  if (/^buy|add/i.test(action)) return 'good';
  if (/sell|trim|exit/i.test(action)) return 'bad';
  if (/discuss|review/i.test(action)) return 'caution';
  return 'plain';
}

/** Splits "Below 14%: averaging down is an option. Above 14%: no adds, review within one week." into rules. */
export function rulesFromText(plan: string): PlanRule[] {
  const out: PlanRule[] = [];
  for (const m of plan.matchAll(/([^.:]+):\s*([^:]+?)(?=(?:\.\s+[^.:]+:)|\.?$)/g)) {
    const when = m[1].trim();
    const then = m[2].trim().replace(/\.$/, '');
    if (!when || !then) continue;
    const action = /sell|exit/i.test(then) ? 'Sell' : /review|discuss/i.test(then) ? 'Review' : /trim/i.test(then) ? 'Trim' : /averag|add|buy/i.test(then) && !/no adds/i.test(then) ? 'Buy' : 'Hold';
    out.push({ action, when: `${when}: ${then}.` });
  }
  return out;
}
