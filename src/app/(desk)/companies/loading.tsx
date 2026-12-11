export default function Loading() {
  return (
    <div className="px-4 sm:px-6 xl:px-10 py-16 text-ink-2">
      <div className="flex items-center gap-3">
        <span className="inline-block w-3 h-3 rounded-full animate-pulse" style={{ background: 'var(--series-1)' }} />
        Loading live prices…
      </div>
      <p className="text-sm text-muted mt-2">The first load of the day can take up to 30 seconds.</p>
    </div>
  );
}
