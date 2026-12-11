import type { FollowStats } from './followCost';

export interface FollowSummary {
  wallets: number;
  trades: number;
  hitRate: number;
  costGapAvgPct: number;
  leaderAvgPct: number;
  followerAvgPct: number;
}

/** Trade-weighted mean of per-wallet follow stats (wallets with no followed trades are skipped). */
export function followSummary(stats: FollowStats[]): FollowSummary | null {
  const xs = stats.filter((s) => s.n > 0 && s.hitRate !== null && s.avgCostGapPct !== null && s.avgLeaderReturnPct !== null && s.avgFollowerReturnPct !== null);
  const trades = xs.reduce((a, s) => a + s.n, 0);
  if (!trades) return null;
  const w = (f: (s: FollowStats) => number | null) => xs.reduce((a, s) => a + s.n * (f(s) as number), 0) / trades;
  return {
    wallets: xs.length,
    trades,
    hitRate: w((s) => s.hitRate),
    costGapAvgPct: w((s) => s.avgCostGapPct),
    leaderAvgPct: w((s) => s.avgLeaderReturnPct),
    followerAvgPct: w((s) => s.avgFollowerReturnPct),
  };
}
