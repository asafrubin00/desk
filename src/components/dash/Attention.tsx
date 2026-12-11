import Link from 'next/link';
import { ALERT_LABEL, type AlertKind, type AttentionItem } from '@/lib/books/attention';

export const ALERT_BORDER: Record<AlertKind, string> = {
  review: 'border-l-bad',
  flag: 'border-l-caution',
  upcoming: 'border-l-[var(--series-1)]',
  data: 'border-l-rule-strong',
};

export function Attention({ items, quiet = 'No alerts.' }: { items: AttentionItem[]; quiet?: string }) {
  if (!items.length)
    return (
      <div className="rounded-lg border border-rule bg-card px-5 py-3 text-sm text-ink-2 flex items-center gap-2">
        <span className="text-good" aria-hidden>●</span> {quiet}
      </div>
    );
  return (
    <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
      {items.map((a) => {
        const body = (
          <>
            <div className="text-[11px] uppercase tracking-wide text-muted">{ALERT_LABEL[a.kind]}</div>
            <div className="font-medium text-ink mt-0.5">{a.title}</div>
            <div className="text-sm text-ink-2 mt-1 leading-relaxed">{a.body}</div>
          </>
        );
        const cls = `rounded-lg border border-rule border-l-4 ${ALERT_BORDER[a.kind]} bg-card px-4 py-3`;
        return a.href ? (
          <Link key={a.key} href={a.href} className={`block ${cls} hover:bg-paper`}>
            {body}
          </Link>
        ) : (
          <div key={a.key} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

export function AlertsHeading() {
  return (
    <div className="flex items-baseline justify-between mb-3">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-2">Alerts</h2>
      <Link href="/alerts" className="text-xs text-link">See all alerts →</Link>
    </div>
  );
}
