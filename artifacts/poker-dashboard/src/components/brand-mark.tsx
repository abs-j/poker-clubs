/** The Poker Clubs mark: a spade on a casino chip. Uses currentColor for the chip edge and spade. */
export function ChipSpade({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeDasharray="5.5 5.5" opacity="0.9" />
      <circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.45" />
      <path
        fill="currentColor"
        d="M16 8.4c-1.9 2.6-5.1 4.3-5.1 7.1 0 1.9 1.5 3.1 3.2 3.1.9 0 1.5-.4 1.8-.8-.1 1.6-.6 2.6-1.8 3.4h3.8c-1.2-.8-1.7-1.8-1.8-3.4.3.4.9.8 1.8.8 1.7 0 3.2-1.2 3.2-3.1 0-2.8-3.2-4.5-5.1-7.1z"
      />
    </svg>
  );
}
