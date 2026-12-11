export type Stance = 'above' | 'around' | 'below';

export interface LpStanceSummary {
  positions: number;
  owners: number;
  above: number;
  around: number;
  below: number;
}

/**
 * Where a DLMM range sits against the reference price.
 * above: all bins above price → holds the stock, sells into a rise.
 * below: all bins below price → holds USDC, buys a dip.
 * around: price inside the range → two-sided.
 */
export function rangeStance(minPrice: number, maxPrice: number, price: number): Stance {
  if (minPrice > price) return 'above';
  if (maxPrice < price) return 'below';
  return 'around';
}

/** Distinct owners per stance (an owner with ranges on both sides counts in both). */
export function lpStanceSummary(positions: { owner: string; minPrice: number; maxPrice: number }[], price: number): LpStanceSummary {
  const by: Record<Stance, Set<string>> = { above: new Set(), around: new Set(), below: new Set() };
  for (const p of positions) by[rangeStance(p.minPrice, p.maxPrice, price)].add(p.owner);
  return {
    positions: positions.length,
    owners: new Set(positions.map((p) => p.owner)).size,
    above: by.above.size,
    around: by.around.size,
    below: by.below.size,
  };
}

/**
 * Convert a DLMM range quoted in the pool's quote token (USDC, SOL, …) to USD by scaling with
 * the ratio to the pool's active price and the CoinGecko reference USD price.
 */
export function rangeToUsd(minPrice: number, maxPrice: number, poolActivePrice: number, refUsd: number | null): { min: number; max: number } | null {
  if (!(poolActivePrice > 0) || refUsd === null || !(refUsd > 0)) return null;
  const k = refUsd / poolActivePrice;
  return { min: minPrice * k, max: maxPrice * k };
}
