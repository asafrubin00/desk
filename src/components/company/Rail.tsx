'use client';

// The company page's left rail: stays in view as you scroll, with the Spidergram, the price
// and numbered links to each section (the one you're reading is highlighted).

import { useEffect, useState } from 'react';
import type { Axis } from '@/lib/calc/insight';
import { Spidergram } from './Snapshot';

export function Rail({
  items,
  axes,
  name,
  ticker,
  price,
  change,
  up,
}: {
  items: { id: string; label: string; n: number | null }[];
  axes: Axis[] | null;
  name: string;
  ticker: string;
  price: string;
  change: string | null;
  up: boolean;
}) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) setActive(seen[0].target.id);
      },
      { rootMargin: '-90px 0px -60% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
  return (
    <aside className="hidden xl:block no-print">
      <div className="sticky top-[4.5rem] max-h-[calc(100vh-5.5rem)] overflow-y-auto pr-2 pb-6">
        {axes && (
          <a href="#overview" className="block -mx-4 pt-1" aria-label="Spidergram">
            <Spidergram axes={axes} size={300} small />
          </a>
        )}
        <p className="font-serif text-xl text-ink leading-tight mt-1">{name}</p>
        <p className="text-xs text-muted">{ticker}</p>
        <p className="mt-2 num">
          <span className="text-ink">{price}</span>
          {change && <span className={`ml-2 text-xs ${up ? 'text-good' : 'text-bad'}`}>{change}</span>}
        </p>
        <nav aria-label="On this page" className="mt-5 border-t border-rule pt-3">
          <ul className="space-y-0.5">
            {items.map((i) => (
              <li key={i.id}>
                <a
                  href={`#${i.id}`}
                  onClick={() => setActive(i.id)}
                  className={`flex gap-3 rounded px-2.5 py-1.5 text-sm border-l-2 ${active === i.id ? 'border-accent bg-card text-ink' : 'border-transparent text-ink-2 hover:text-ink'}`}
                >
                  <span className="w-4 text-right text-muted num">{i.n ?? ''}</span>
                  {i.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </aside>
  );
}
