'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';

/** "Prices as of 14:05 · Refresh". Also refreshes itself every 10 minutes while the tab is open. */
export function RefreshedAt({ at }: { at: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Formatted by hand: browsers and the server format dates slightly differently, which breaks hydration.
  const label = ukStamp(at);
  useEffect(() => {
    const t = setInterval(() => start(() => router.refresh()), 10 * 60_000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <div className="text-xs text-muted flex items-center gap-3">
      <span>Updated {label} UK time</span>
      <button onClick={() => start(() => router.refresh())} className="px-3 py-1.5 rounded border border-rule hover:text-ink disabled:opacity-50" disabled={pending}>
        {pending ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  );
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function ukStamp(iso: string) {
  const d = new Date(iso);
  // UK time: GMT, or BST (+1h) from the last Sunday of March to the last Sunday of October.
  const y = d.getUTCFullYear();
  const lastSun = (m: number) => {
    const x = new Date(Date.UTC(y, m + 1, 0, 1));
    x.setUTCDate(x.getUTCDate() - x.getUTCDay());
    return x.getTime();
  };
  const bst = d.getTime() >= lastSun(2) && d.getTime() < lastSun(9);
  const u = new Date(d.getTime() + (bst ? 3_600_000 : 0));
  const hh = String(u.getUTCHours()).padStart(2, '0');
  const mm = String(u.getUTCMinutes()).padStart(2, '0');
  return `${DAYS[u.getUTCDay()]} ${u.getUTCDate()} ${MONTHS[u.getUTCMonth()]}, ${hh}:${mm}`;
}
