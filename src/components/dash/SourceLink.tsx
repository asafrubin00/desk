'use client';

import type { ReactNode } from 'react';

/** An outbound link to where a number comes from. Opens in a new tab and doesn't trigger the row it sits in. */
export function SourceLink({ href, children, title }: { href: string; children: ReactNode; title?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} onClick={(e) => e.stopPropagation()} className="underline decoration-dotted underline-offset-4 decoration-muted hover:decoration-ink">
      {children}
    </a>
  );
}
