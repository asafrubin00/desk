'use client';

// A setting kept in the page link (?name=value), so a link someone is sent opens the same way.
// The server renders the default; the browser then reads the link.

import { useCallback, useSyncExternalStore } from 'react';

const EVENT = 'desk:urlparam';
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('popstate', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('popstate', cb);
  };
};

/** The raw value of one link parameter, and a setter. Setting it to null (or the default) takes it out of the link. */
export function useUrlParam(name: string, fallback: string | null = null): [string | null, (v: string | null) => void] {
  const raw = useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).get(name), () => null);
  const set = useCallback(
    (v: string | null) => {
      const url = new URL(window.location.href);
      if (v === null || v === fallback) url.searchParams.delete(name);
      else url.searchParams.set(name, v);
      window.history.replaceState(window.history.state, '', url);
      window.dispatchEvent(new Event(EVENT));
    },
    [name, fallback],
  );
  return [raw ?? fallback, set];
}
