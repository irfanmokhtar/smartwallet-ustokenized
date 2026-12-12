import type { LpVenue } from './snapshot-types';

export const VENUE_LABEL: Record<LpVenue, string> = { meteora: 'Meteora DLMM', 'raydium-clmm': 'Raydium CLMM', orca: 'Orca Whirlpool' };
export const VENUE_SHORT: Record<LpVenue, string> = { meteora: 'Meteora', 'raydium-clmm': 'Raydium', orca: 'Orca' };
/** CoinGecko onchain DEX ids that belong to each venue (for the coverage line). */
export const VENUE_DEX_IDS: Record<LpVenue, string[]> = { meteora: ['meteora'], 'raydium-clmm': ['raydium-clmm'], orca: ['orca'] };
/** Token icons from CoinGecko (RAY, ORCA, MET), saved in public/brand. */
export const VENUE_LOGO: Record<LpVenue, string> = { meteora: '/brand/meteora.png', 'raydium-clmm': '/brand/raydium.jpg', orca: '/brand/orca.png' };
export const venueOf = (v: LpVenue | undefined): LpVenue => v ?? 'meteora';

/** Each venue's own page for the pool. Raydium has no per-pool info page; its CLMM create-position page for the pool shows the pool's liquidity, volume and price. */
export function poolUrl(venue: LpVenue | undefined, address: string): string {
  switch (venueOf(venue)) {
    case 'meteora':
      return `https://app.meteora.ag/dlmm/${address}`;
    case 'raydium-clmm':
      return `https://raydium.io/clmm/create-position/?pool_id=${address}`;
    case 'orca':
      return `https://www.orca.so/pools/${address}`;
  }
}
