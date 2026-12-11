/** The Desk mark: a D in a rounded square. */
export function Mark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <rect x="4" y="4" width="92" height="92" rx="22" fill="none" stroke="currentColor" strokeWidth="5" />
      <path d="M34 27h15c15 0 25 9.5 25 23s-10 23-25 23H34z" fill="none" stroke="currentColor" strokeWidth="7" strokeLinejoin="round" />
    </svg>
  );
}
