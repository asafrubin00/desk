'use client';

export function PrintButton() {
  return (
    <button onClick={() => window.print()} className="text-sm px-3 py-1.5 rounded bg-ink text-paper">
      Print / save as PDF
    </button>
  );
}
