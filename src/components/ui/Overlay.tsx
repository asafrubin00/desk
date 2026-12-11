'use client';

// Confirmation dialogs and toasts for the whole Desk. Call confirmDialog() or toast() from
// anywhere; <OverlayHost /> (in the layout) draws them.

import { useEffect, useRef, useState, type ReactNode } from 'react';

interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
}
interface ToastOpts {
  action?: { label: string; run: () => void };
  ms?: number;
}

type Pending = ConfirmOpts & { resolve: (ok: boolean) => void };
let showConfirm: ((p: Pending) => void) | null = null;
let showToast: ((text: string, o: ToastOpts) => void) | null = null;

/** Asks before doing something; resolves true if confirmed. Falls back to the browser's confirm if the host isn't mounted. */
export function confirmDialog(o: ConfirmOpts): Promise<boolean> {
  if (!showConfirm) return Promise.resolve(window.confirm(o.title));
  return new Promise((resolve) => showConfirm!({ ...o, resolve }));
}

/** A short message at the bottom of the screen, optionally with an action such as Undo. */
export function toast(text: string, o: ToastOpts = {}) {
  showToast?.(text, o);
}

/** Copies text and says so; falls back to a hidden text box where the clipboard API isn't allowed. */
export async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    el.remove();
  }
  toast(done);
}

export function OverlayHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; o: ToastOpts }[]>([]);
  const ok = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    showConfirm = setPending;
    showToast = (text, o) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t.slice(-2), { id, text, o }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), o.ms ?? (o.action ? 8000 : 4000));
    };
    return () => {
      showConfirm = null;
      showToast = null;
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    ok.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  function close(v: boolean) {
    pending?.resolve(v);
    setPending(null);
  }

  return (
    <>
      {pending && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" className="w-full max-w-md rounded-xl border border-rule-strong bg-card shadow-2xl p-5">
            <h2 id="confirm-title" className="text-base font-medium text-ink">{pending.title}</h2>
            {pending.body && <div className="mt-2 text-sm text-ink-2 space-y-2">{pending.body}</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => close(false)} className="px-3 py-1.5 rounded border border-rule-strong text-sm text-ink-2 hover:text-ink">
                {pending.cancel ?? 'Cancel'}
              </button>
              <button
                ref={ok}
                onClick={() => close(true)}
                className={`px-3 py-1.5 rounded text-sm font-medium ${pending.danger ? 'bg-bad text-paper' : 'bg-ink text-paper'}`}
              >
                {pending.confirm ?? 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="fixed z-[55] bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-center gap-4 rounded-lg border border-rule-strong bg-card shadow-2xl px-4 py-2.5 text-sm text-ink">
            <span>{t.text}</span>
            {t.o.action && (
              <button
                onClick={() => {
                  t.o.action!.run();
                  setToasts((x) => x.filter((y) => y.id !== t.id));
                }}
                className="text-link font-medium"
              >
                {t.o.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
