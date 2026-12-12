import type { LpPoolRecord, LpVenue, LpWalletEntry, Snapshot } from '../snapshot-types';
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

/**
 * The main snapshot is rebuilt from scratch and only knows Meteora. Copy the last good Raydium/Orca
 * results (and the LP method check) from the previous snapshot so a failed or skipped snapshot:clmm
 * run leaves yesterday's data in place, each item still carrying its own fetched_at. A successful
 * snapshot:clmm run replaces these by venue. Mutates and returns `next`.
 */
export function carryForwardLp(prev: Snapshot | null, next: Snapshot): Snapshot {
  if (!prev) return next;
  const isOther = (v: LpVenue | undefined) => (v ?? 'meteora') !== 'meteora';
  const prevStocks = new Map(prev.stocks.map((s) => [s.ticker, s]));
  for (const s of next.stocks) {
    const old = prevStocks.get(s.ticker);
    if (old) s.lp = [...s.lp.filter((p) => !isOther(p.venue)), ...old.lp.filter((p) => isOther(p.venue))];
  }
  for (const [addr, w] of Object.entries(next.wallets)) {
    const old = prev.wallets[addr];
    if (old?.lp_positions) w.lp_positions = [...(w.lp_positions ?? []).filter((x) => !isOther(x.venue)), ...old.lp_positions.filter((x) => isOther(x.venue))];
  }
  if (prev.lp_coverage && !next.lp_coverage) next.lp_coverage = prev.lp_coverage;
  if (prev.lp_method_check && !next.lp_method_check) next.lp_method_check = prev.lp_method_check;
  if (prev.lp_wallets_meta?.venues) next.lp_wallets_meta = { ...(prev.lp_wallets_meta ?? {}), ...(next.lp_wallets_meta ?? {}), venues: { ...prev.lp_wallets_meta.venues, ...(next.lp_wallets_meta?.venues ?? {}) } };
  next.notes = [...next.notes, ...prev.notes.filter((n) => n.startsWith('clmm-lp:') && !next.notes.includes(n))];
  return next;
}
