/** App mark: one curled tail. Deliberately not a gecko or a coin (CoinGecko kit: no look-alike marks). */
export function TailMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={36} height={36} aria-hidden className={className}>
      <path
        d="M2.5 20.5C8 20.5 13 18 15.8 13.2 18.6 8.4 17 3.6 12.9 4.1 9.9 4.5 9.6 8.6 12.3 9.6c1.9.7 3.3-.6 2.9-2.2"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
