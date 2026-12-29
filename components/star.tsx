/** Vesper's mark: the evening star */
export function Star({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <path fill="currentColor" d="M12 1.5c.5 4.9 2.4 7.6 7.3 8.4-4.9.8-6.8 3.5-7.3 8.6-.5-5.1-2.4-7.8-7.3-8.6 4.9-.8 6.8-3.5 7.3-8.4Z" />
      <circle cx="19.5" cy="19" r="1.4" fill="currentColor" opacity=".7" />
    </svg>
  );
}
