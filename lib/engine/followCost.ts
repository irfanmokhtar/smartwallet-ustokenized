import type { Candle } from '../types';

/**
 * Price at `ts` from minute candles (any order): close of the last candle that started at or
 * before `ts`. Gaps mean no swaps, so the last close still stands, up to `maxGapSec`.
 */
export function priceAt(candles: Candle[], ts: number, maxGapSec = 6 * 3600): { price: number; candleTs: number } | null {
  let best: Candle | null = null;
  for (const c of candles) if (c[0] <= ts && (!best || c[0] > best[0])) best = c;
  if (!best || ts - best[0] > maxGapSec) return null;
  return { price: best[4], candleTs: best[0] };
}

/**
 * Constant-product price impact for a swap of `sizeUsd` into a pool holding `reserveUsd`
 * (both sides): avg execution slippage = size / quote reserve = 2·size / reserve.
 * Conservative for concentrated pools (DLMM/CLMM); a live Jupiter quote is authoritative.
 */
export function estimateSlippagePct(sizeUsd: number, reserveUsd: number | null): number | null {
  if (!reserveUsd || reserveUsd <= 0) return null;
  return ((2 * sizeUsd) / reserveUsd) * 100;
}

export interface FollowOutcome {
  leaderReturnPct: number;
  followerReturnPct: number;
  costGapPct: number;
  followerEntry: number;
}

/**
 * Leader vs a follower who copies `delayMin` minutes later.
 * Buy: return to now. Sell: move avoided (positive if price fell since).
 * Leader is marked to market at `nowPrice`; follower pays `slippagePct` on entry and exit.
 */
export function followOutcome(
  leader: { side: 'buy' | 'sell'; ts: number; price_usd: number },
  candles: Candle[],
  delayMin: number,
  nowPrice: number,
  slippagePct: number,
): FollowOutcome | null {
  const at = priceAt(candles, leader.ts + delayMin * 60);
  if (!at || !(leader.price_usd > 0) || !(nowPrice > 0)) return null;
  const s = slippagePct / 100;
  const entry = at.price;
  const leaderReturnPct = leader.side === 'buy' ? (nowPrice / leader.price_usd - 1) * 100 : (leader.price_usd / nowPrice - 1) * 100;
  const followerReturnPct =
    leader.side === 'buy' ? ((nowPrice * (1 - s)) / (entry * (1 + s)) - 1) * 100 : ((entry * (1 - s)) / (nowPrice * (1 + s)) - 1) * 100;
  return { leaderReturnPct, followerReturnPct, costGapPct: leaderReturnPct - followerReturnPct, followerEntry: entry };
}

export interface FollowStats {
  n: number;
  hitRate: number | null;
  avgCostGapPct: number | null;
  avgLeaderReturnPct: number | null;
  avgFollowerReturnPct: number | null;
}

export function walletFollowStats(outs: FollowOutcome[]): FollowStats {
  if (!outs.length) return { n: 0, hitRate: null, avgCostGapPct: null, avgLeaderReturnPct: null, avgFollowerReturnPct: null };
  const avg = (f: (o: FollowOutcome) => number) => outs.reduce((s, o) => s + f(o), 0) / outs.length;
  return {
    n: outs.length,
    hitRate: outs.filter((o) => o.followerReturnPct > 0).length / outs.length,
    avgCostGapPct: avg((o) => o.costGapPct),
    avgLeaderReturnPct: avg((o) => o.leaderReturnPct),
    avgFollowerReturnPct: avg((o) => o.followerReturnPct),
  };
}
