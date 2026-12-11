// The phone widget: returns of each book and the S&P 500 from one common start date.
// Pure functions; the server gathers the paths (see lib/server/widget.ts).

export type Path = { date: string; ret: number }[]; // cumulative return from the path's own start

export interface WidgetLine {
  key: string;
  label: string;
  color: string;
  /** Return since the common start. */
  ret: number | null;
  /** Return over the last month. */
  month: number | null;
  /** Cumulative return since the common start, one point per trading day. */
  points: [string, number][];
}

export interface WidgetData {
  asOf: string;
  start: string;
  startLabel: string;
  lines: WidgetLine[];
  link: string;
}

/** Re-bases a cumulative path to start from the last point before `from` (the close before the period begins). */
export function rebase(path: Path, from: string): Path {
  if (!path.length) return [];
  const base = [...path].reverse().find((p) => p.date < from) ?? path[0];
  return path.filter((p) => p.date >= base.date).map((p) => ({ date: p.date, ret: (1 + p.ret) / (1 + base.ret) - 1 }));
}

/** Several baskets as one, weighted by the money in each. Dates follow the first path. */
export function combine(paths: { weight: number; path: Path }[]): Path {
  const total = paths.reduce((a, p) => a + p.weight, 0);
  if (!paths.length || total <= 0) return [];
  const maps = paths.map((p) => ({ w: p.weight, m: new Map(p.path.map((x) => [x.date, x.ret])) }));
  return paths[0].path.map(({ date }) => {
    let v = 0;
    for (const { w, m } of maps) v += w * (1 + (m.get(date) ?? 0));
    return { date, ret: v / total - 1 };
  });
}

const shiftDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

export function line(key: string, label: string, color: string, path: Path, start: string): WidgetLine {
  const since = rebase(path, start);
  const last = since.at(-1);
  const month = last ? rebase(path, shiftDays(last.date, -30)).at(-1)?.ret ?? null : null;
  return { key, label, color, ret: last?.ret ?? null, month, points: since.map((p) => [p.date, Number(p.ret.toFixed(5))]) };
}
