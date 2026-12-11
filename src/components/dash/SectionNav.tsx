'use client';

import { useEffect, useState } from 'react';

/** A sticky row of links to the sections of a long page; highlights the one in view. */
export function SectionNav({ items, top = 'top-[6.35rem]', aside }: { items: { id: string; label: string }[]; top?: string; aside?: React.ReactNode }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (seen[0]) setActive(seen[0].target.id);
      },
      { rootMargin: '-160px 0px -55% 0px' },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label="On this page" className={`no-print sticky ${top} z-10 -mx-4 sm:-mx-6 xl:-mx-10 px-4 sm:px-6 xl:px-10 py-2 bg-paper/90 backdrop-blur border-b border-rule`}>
      <div className="flex gap-1 overflow-x-auto">
        {items.map((i) => (
          <a
            key={i.id}
            href={`#${i.id}`}
            onClick={() => setActive(i.id)}
            className={`px-3 py-1 rounded-full text-xs whitespace-nowrap border ${active === i.id ? 'bg-ink text-paper border-ink' : 'border-rule text-ink-2 hover:text-ink'}`}
          >
            {i.label}
          </a>
        ))}
        {aside && <div className="ml-auto pl-3 shrink-0 self-center">{aside}</div>}
      </div>
    </nav>
  );
}
