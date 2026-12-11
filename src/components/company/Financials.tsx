'use client';

// Financial statements from the filings: annual (up to eight years plus trailing twelve
// months) or the last eight quarters, and the latest balance sheet.

import { useState } from 'react';
import type { FinRow } from '@/lib/server/profile';

const LINES: { key: string; label: string; perShare?: boolean; shares?: boolean; strong?: boolean }[] = [
  { key: 'revenue', label: 'Revenue', strong: true },
  { key: 'grossProfit', label: 'Gross profit' },
  { key: 'operatingIncome', label: 'Operating profit' },
  { key: 'pretaxIncome', label: 'Profit before tax' },
  { key: 'incomeTax', label: 'Tax' },
  { key: 'netIncome', label: 'Net profit', strong: true },
  { key: 'epsDiluted', label: 'Diluted EPS', perShare: true },
  { key: 'dilutedShares', label: 'Diluted shares', shares: true },
  { key: 'ocf', label: 'Operating cash flow', strong: true },
  { key: 'capex', label: 'Capital expenditure' },
  { key: 'fcf', label: 'Free cash flow', strong: true },
  { key: 'sbc', label: 'Share-based pay' },
  { key: 'dAndA', label: 'Depreciation and amortisation' },
  { key: 'dividendsPaid', label: 'Dividends paid' },
  { key: 'buybacks', label: 'Share buybacks' },
  { key: 'acquisitions', label: 'Acquisitions' },
];

export function Financials({
  annual,
  quarters,
  ttm,
  balance,
  source,
}: {
  annual: FinRow[];
  quarters: FinRow[];
  ttm: FinRow | null;
  balance: { asOf: string | null; lines: { label: string; value: number | null }[] } | null;
  source: string | null;
}) {
  const [view, setView] = useState<'annual' | 'quarterly'>('annual');
  const [all, setAll] = useState(false);
  const cols = view === 'annual' ? [...annual.slice(all ? -8 : -5), ...(ttm ? [ttm] : [])] : quarters;
  if (!annual.length && !quarters.length) return <p className="text-sm text-muted">No financial statements available for this company.</p>;
  const biggest = Math.max(...cols.flatMap((c) => [c.values.revenue, c.values.netIncome, c.values.ocf].map((v) => Math.abs(v ?? 0))));
  const unit = biggest >= 5e9 ? { div: 1e9, label: '$bn', dp: 1 } : { div: 1e6, label: '$m', dp: 0 };
  const lines = LINES.filter((l) => cols.some((c) => c.values[l.key] !== null && c.values[l.key] !== undefined));
  const cell = (l: (typeof LINES)[number], v: number | null | undefined) => {
    if (v === null || v === undefined) return '-';
    if (l.perShare) return v.toFixed(2);
    if (l.shares) return `${(v / 1e9).toFixed(2)}bn`;
    const n = v / unit.div;
    return n.toLocaleString('en-US', { minimumFractionDigits: unit.dp, maximumFractionDigits: unit.dp });
  };
  const growth = (key: string) => {
    const a = annual.at(-1)?.values[key];
    const b = annual.at(-2)?.values[key];
    return a && b && b > 0 ? a / b - 1 : null;
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
        {(['annual', 'quarterly'] as const).map((v) => (
          <button key={v} onClick={() => setView(v)} className={`px-3 py-1 rounded-full border ${view === v ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`}>
            {v === 'annual' ? 'Annual' : 'Quarterly'}
          </button>
        ))}
        {view === 'annual' && annual.length > 5 && (
          <button onClick={() => setAll((a) => !a)} className="text-link ml-1">{all ? 'Last five years' : `All ${Math.min(annual.length, 8)} years`}</button>
        )}
        <span className="ml-auto text-muted">{unit.label} except per-share figures{view === 'quarterly' ? ' · quarterly filings carry fewer lines' : ''}</span>
      </div>
      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-sm num min-w-[620px]">
          <thead>
            <tr className="text-xs text-muted border-b border-rule">
              <th className="pl-5 px-3 py-2 text-left font-medium">{view === 'annual' ? 'Year' : 'Quarter'}</th>
              {cols.map((c) => (
                <th key={c.label + c.end} className="px-3 py-2 text-right font-medium whitespace-nowrap" title={`Period to ${c.end}`}>
                  {c.label === 'TTM' ? 'Last 12 months' : c.label}
                </th>
              ))}
              {view === 'annual' && <th className="pr-5 px-3 py-2 text-right font-medium">Latest year growth</th>}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className="border-t border-rule">
                <td className={`pl-5 px-3 py-1.5 whitespace-nowrap ${l.strong ? 'text-ink font-medium' : 'text-ink-2'}`}>{l.label}{l.perShare ? ' ($)' : ''}</td>
                {cols.map((c) => (
                  <td key={c.label + c.end} className={`px-3 py-1.5 text-right ${l.strong ? 'text-ink' : 'text-ink-2'}`}>{cell(l, c.values[l.key])}</td>
                ))}
                {view === 'annual' && (
                  <td className="pr-5 px-3 py-1.5 text-right text-xs">
                    {(() => {
                      const g = l.shares || l.key === 'capex' || l.key === 'incomeTax' ? null : growth(l.key);
                      return g === null ? '' : <span className={g >= 0 ? 'text-good' : 'text-bad'}>{g >= 0 ? '+' : ''}{(g * 100).toFixed(1)}%</span>;
                    })()}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {balance && balance.lines.some((x) => x.value !== null) && (
        <div className="mt-6">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-2 mb-2">Balance sheet{balance.asOf ? ` at ${new Date(`${balance.asOf}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}` : ''}</h3>
          <dl className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 text-sm num">
            {balance.lines.filter((x) => x.value !== null).map((x) => (
              <div key={x.label} className="flex justify-between border-b border-dashed border-rule-strong py-1.5">
                <dt className="text-muted">{x.label}</dt>
                <dd>{(x.value! / unit.div).toLocaleString('en-US', { minimumFractionDigits: unit.dp, maximumFractionDigits: unit.dp })}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {source && <p className="text-xs text-muted mt-3">From {source}. Each figure is as filed; free cash flow is operating cash flow less capital expenditure.</p>}
    </div>
  );
}
