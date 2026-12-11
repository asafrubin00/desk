// The Spidergram in the Overview: the shape, and each axis's score linking to its section.

import type { Axis } from '@/lib/calc/insight';
import { Spidergram } from './Snapshot';

const SECTION: Record<Axis['key'], string> = { value: 'valuation', future: 'future', past: 'past', health: 'health', dividends: 'dividends' };

export function SpiderSummary({ axes }: { axes: Axis[] }) {
  return (
    <div>
      <div className="-mx-4 -mt-3 xl:hidden">
        <Spidergram axes={axes} size={240} />
      </div>
      <ul className="space-y-1.5 mt-1">
        {axes.map((a) => (
          <li key={a.key}>
            <a href={`#${SECTION[a.key]}`} className="flex items-center gap-3 text-sm hover:text-ink text-ink-2">
              <span className="flex-1">{a.label}</span>
              <span className="flex gap-0.5" aria-hidden>
                {Array.from({ length: 6 }, (_, i) => (
                  <span key={i} className={`w-2.5 h-1.5 rounded-sm ${i < a.score ? (a.score >= 4 ? 'bg-good' : a.score >= 2 ? 'bg-caution' : 'bg-bad') : 'bg-rule-strong'}`} />
                ))}
              </span>
              <span className="w-8 text-right text-xs text-muted num">{a.score}/6</span>
            </a>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted mt-3">Six plain checks per axis; click one to see them.</p>
    </div>
  );
}
