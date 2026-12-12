import type { LpVenue } from './snapshot-types';

export const VENUE_LABEL: Record<LpVenue, string> = { meteora: 'Meteora DLMM', 'raydium-clmm': 'Raydium CLMM', orca: 'Orca Whirlpool' };
export const VENUE_SHORT: Record<LpVenue, string> = { meteora: 'Meteora', 'raydium-clmm': 'Raydium', orca: 'Orca' };
/** CoinGecko onchain DEX ids that belong to each venue (for the coverage line). */
export const VENUE_DEX_IDS: Record<LpVenue, string[]> = { meteora: ['meteora'], 'raydium-clmm': ['raydium-clmm'], orca: ['orca'] };
export const venueOf = (v: LpVenue | undefined): LpVenue => v ?? 'meteora';

/** Meteora has its own pool page; for CLMM pools use GeckoTerminal, which lists every venue. */
export function poolUrl(venue: LpVenue | undefined, address: string): string {
  return venueOf(venue) === 'meteora' ? `https://app.meteora.ag/dlmm/${address}` : `https://www.geckoterminal.com/solana/pools/${address}`;
}
