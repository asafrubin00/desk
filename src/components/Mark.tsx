/** The Desk monogram: D in a double ring, in the same style as the favicon. */
export function Mark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <circle cx="50" cy="50" r="47" fill="none" stroke="#b39a62" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="41" fill="none" stroke="#b39a62" strokeWidth="1.2" />
      <text x="50" y="67" textAnchor="middle" fill="#e9e2d0" fontFamily="Georgia, 'Times New Roman', serif" fontSize="50">D</text>
    </svg>
  );
}
