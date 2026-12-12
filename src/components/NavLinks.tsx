'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export const LINKS = [
  { href: '/', label: 'News', match: (p: string) => p === '/' },
  { href: '/portfolio', label: 'Portfolio', match: (p: string) => p.startsWith('/portfolio') },
  { href: '/companies', label: 'Companies', match: (p: string) => p.startsWith('/companies') },
  { href: '/approach', label: 'Approach', match: (p: string) => p.startsWith('/approach') },
  { href: '/assessments', label: 'Assessments', match: (p: string) => p.startsWith('/assessments') || p.startsWith('/a/') },
  { href: '/alerts', label: 'Alerts', match: (p: string) => p.startsWith('/alerts') },
];

/** The demo opens on the portfolio, so it comes first and News lives at /news. */
const DEMO_LINKS = [LINKS[1], { href: '/news', label: 'News', match: (p: string) => p === '/news' }, ...LINKS.slice(2)];
const linksFor = (demo?: boolean) => (demo ? DEMO_LINKS : LINKS);

export function NavLinks({ demo }: { demo?: boolean }) {
  const path = usePathname();
  const LINKS = linksFor(demo);
  return (
    <nav className="hidden lg:flex items-center gap-1 text-sm min-w-0">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={l.match(path) ? 'page' : undefined}
          className={l.match(path) ? 'px-2 sm:px-3 py-1.5 rounded bg-card text-ink font-medium' : 'px-2 sm:px-3 py-1.5 rounded text-ink-2 hover:text-ink'}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

/** Phones and small tablets: one Menu button with every section, Security and sign-out. */
export function MobileMenu({ email, account, demo }: { email: string; account: ReactNode; demo?: boolean }) {
  const path = usePathname();
  const LINKS = linksFor(demo);
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(path);
  // Close after navigating.
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);
  const current = LINKS.find((l) => l.match(path))?.label ?? (path.startsWith('/security') ? 'Security' : path.startsWith('/widget') ? 'Phone widget' : '');
  return (
    <div className="lg:hidden ml-auto flex items-center gap-3">
      <span className="text-sm text-ink">{current}</span>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="mobile-menu"
        className="px-3 py-1.5 rounded border border-rule text-sm text-ink-2 hover:text-ink"
      >
        {open ? 'Close' : 'Menu'}
      </button>
      {open && (
        <div id="mobile-menu" className="absolute left-0 right-0 top-14 border-b border-rule bg-card shadow-lg">
          <nav className="px-4 py-2 flex flex-col text-[15px]" aria-label="Sections">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} aria-current={l.match(path) ? 'page' : undefined} className={`py-2.5 border-b border-rule ${l.match(path) ? 'text-ink font-medium' : 'text-ink-2'}`}>
                {l.label}
              </Link>
            ))}
            <Link href="/security" className={`py-2.5 border-b border-rule ${path.startsWith('/security') ? 'text-ink font-medium' : 'text-ink-2'}`}>Security</Link>
            <Link href="/widget" className={`py-2.5 border-b border-rule ${path.startsWith('/widget') ? 'text-ink font-medium' : 'text-ink-2'}`}>Phone widget</Link>
            <div className="py-3 flex items-center justify-between text-xs text-muted">
              <span className="truncate">{email}</span>
              {account}
            </div>
          </nav>
        </div>
      )}
    </div>
  );
}
