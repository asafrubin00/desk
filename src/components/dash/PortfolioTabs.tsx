'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/portfolio', label: 'Trading 212', exact: true },
  { href: '/portfolio/playground', label: 'Playground' },
];

export function PortfolioTabs() {
  const path = usePathname();
  return (
    <nav className="no-print sticky top-14 z-20 -mx-4 sm:-mx-6 xl:-mx-10 px-4 sm:px-6 xl:px-10 bg-paper/90 backdrop-blur border-b border-rule mb-6">
      <div className="flex gap-1 overflow-x-auto">
        {TABS.map((t) => {
          const on = t.exact ? path === t.href : path.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? 'page' : undefined}
              className={`px-3 py-3 text-sm whitespace-nowrap border-b-2 -mb-px ${on ? 'border-accent text-ink font-medium' : 'border-transparent text-ink-2 hover:text-ink'}`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
