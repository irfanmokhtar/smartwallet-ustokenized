import type { LpPoolRecord, LpVenue, LpWalletEntry } from '../snapshot-types';
import type { WalletStatus } from '../types';
import { scoreLp } from './lpScore';

/**
 * One LP wallet entry per owner from every venue's position records, scored once across all
 * venues (an LP active on Meteora and Raydium is judged on both). Pure.
 */
export function rebuildLpWallets(
  sources: Partial<Record<LpVenue, Record<string, LpPoolRecord[]>>>,
  traderStatus: (owner: string) => WalletStatus | null,
  nowTs: number,
): Record<string, LpWalletEntry> {
  const byOwner = new Map<string, LpPoolRecord[]>();
  for (const recs of Object.values(sources)) for (const [owner, list] of Object.entries(recs ?? {})) byOwner.set(owner, [...(byOwner.get(owner) ?? []), ...list]);
  const out: Record<string, LpWalletEntry> = {};
  for (const [owner, recs] of byOwner) {
    const positions = recs.flatMap((r) => r.positions);
    if (!positions.length) continue;
    const venues = [...new Set(recs.map((r) => r.venue))];
    out[owner] = {
      address: owner,
      score: scoreLp(positions, nowTs),
      trader_status: traderStatus(owner),
      pools: recs.map((r) => {
        const closed = r.positions.filter((p) => p.isClosed);
        return {
          pool: r.pool,
          name: r.name,
          ticker: r.ticker,
          venue: r.venue,
          source_endpoint: r.source_endpoint,
          positions: r.positions.length,
          closed: closed.length,
          realized_pnl_usd: closed.reduce((a, p) => a + p.pnlUsd, 0),
          unrealized_pnl_usd: r.positions.filter((p) => !p.isClosed).reduce((a, p) => a + p.pnlUsd, 0),
          fees_usd: r.positions.reduce((a, p) => a + p.feesUsd, 0),
        };
      }),
      source_endpoint: venues.length === 1 ? recs[0].source_endpoint : `${venues.length} venues: ${venues.join(', ')}`,
      fetched_at: recs.map((r) => r.fetched_at).sort().at(-1)!,
    };
  }
  return out;
}
