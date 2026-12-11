'use client';

// Back and forward buttons for the header, and scroll memory: the scroll position of each
// page is saved as you go, and restored when you come back to it with back/forward, once
// the page is tall enough (pages that load prices may take a moment).

import { Suspense, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { cameBack, clearCameBack, recall, remember } from '@/lib/nav-memory';

function Keeper() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const key = `scroll:${pathname}?${search}`;

  useEffect(() => {
    try {
      history.scrollRestoration = 'manual';
    } catch {
      /* older browsers */
    }
  }, []);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      if (t) return;
      t = setTimeout(() => {
        t = null;
        remember(key, window.scrollY);
      }, 120);
    };
    window.addEventListener('scroll', save, { passive: true });
    return () => {
      window.removeEventListener('scroll', save);
      if (t) clearTimeout(t);
    };
  }, [key]);

  useEffect(() => {
    const back = cameBack();
    clearCameBack();
    if (!back) return;
    const target = recall<number>(key);
    if (!target) return;
    const started = Date.now();
    let frame = 0;
    const tryScroll = () => {
      if (document.documentElement.scrollHeight >= target + window.innerHeight * 0.5 || Date.now() - started > 4000) {
        window.scrollTo(0, target);
        return;
      }
      frame = requestAnimationFrame(tryScroll);
    };
    tryScroll();
    // Stop trying if the reader starts scrolling themselves.
    const stop = () => cancelAnimationFrame(frame);
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
    };
  }, [key]);

  return null;
}

export function NavMemory() {
  return (
    <Suspense>
      <Keeper />
    </Suspense>
  );
}

export function BackForward() {
  const router = useRouter();
  const btn = 'w-7 h-7 inline-flex items-center justify-center rounded text-ink-2 hover:text-ink hover:bg-card text-lg leading-none';
  return (
    <div className="flex items-center gap-0.5" aria-label="History">
      <button type="button" onClick={() => router.back()} className={btn} title="Back" aria-label="Back">
        ‹
      </button>
      <button type="button" onClick={() => router.forward()} className={btn} title="Forward" aria-label="Forward">
        ›
      </button>
    </div>
  );
}
