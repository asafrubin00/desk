// Remembering where you were. Browser back/forward should land you on the same scroll
// position, with the same filters, as when you left. Client-only helpers.

let pop = false;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    pop = true;
  });
}

/** True while rendering a page reached with the browser's (or our) back/forward. */
export const cameBack = () => pop;
export const clearCameBack = () => {
  pop = false;
};

export function remember<T>(key: string, value: T) {
  try {
    sessionStorage.setItem(`desk:${key}`, JSON.stringify(value));
  } catch {
    /* private mode or full: not essential */
  }
}

export function recall<T>(key: string): T | null {
  try {
    const v = sessionStorage.getItem(`desk:${key}`);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
