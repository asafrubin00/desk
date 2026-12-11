'use client';

// Opens the Ask panel with a question already asked (e.g. "Catch me up on MercadoLibre").

export function AskButton({ label, prompt, ticker, brief = false }: { label: string; prompt: string; ticker?: string; brief?: boolean }) {
  return (
    <button
      onClick={() => window.dispatchEvent(new CustomEvent('desk:ask', { detail: { prompt, ticker: ticker ?? null, brief } }))}
      className="px-3 py-1.5 rounded border border-ai-rule bg-ai-bg text-sm text-ai hover:brightness-125"
    >
      ✦ {label}
    </button>
  );
}
