import { VENUE_LABEL, VENUE_LOGO, VENUE_SHORT, poolUrl, venueOf } from '@/lib/venues';
import type { LpVenue } from '@/lib/snapshot-types';

/** Opens the pool on its venue's own site: venue logo + name, full pool address in the tooltip. */
export function PoolButton({ venue, pool }: { venue: LpVenue | undefined; pool: string }) {
  const v = venueOf(venue);
  return (
    <a
      href={poolUrl(v, pool)}
      target="_blank"
      rel="noreferrer"
      title={`Open pool ${pool} on ${VENUE_LABEL[v]}`}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-rule bg-card py-0.5 pl-0.5 pr-2 align-middle text-xs font-medium text-ink no-underline transition-colors hover:border-engrave hover:text-engrave"
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- 50px static icon */}
      <img src={VENUE_LOGO[v]} alt="" width={16} height={16} className="rounded-full" />
      {VENUE_SHORT[v]}
      <span aria-hidden className="text-mute">↗</span>
    </a>
  );
}
