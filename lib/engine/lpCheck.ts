/**
 * Cross-check of the transfer-based LP history method against Meteora's own position accounting.
 * Pure helpers; the fetching lives in scripts/validate-lp-method.ts.
 */

export interface PoolTransfer {
  tx: string;
  ts: number;
  mint: string;
  /** Positive = into the pool (deposit side), negative = out of the pool. Human units. */
  signed: number;
}

export interface LpTxFlow {
  tx: string;
  ts: number;
  kind: 'deposit' | 'withdraw';
  amounts: Record<string, number>;
}

/**
 * Group one wallet's transfers with a pool into LP-shaped transactions. A swap through the pool
 * moves one token in and another out, so it is dropped; a transaction whose pool transfers all go
 * the same way is a deposit (all into the pool) or a withdrawal / fee claim (all out of it).
 */
export function lpTxFlows(transfers: PoolTransfer[]): LpTxFlow[] {
  const byTx = new Map<string, PoolTransfer[]>();
  for (const t of transfers) byTx.set(t.tx, [...(byTx.get(t.tx) ?? []), t]);
  const out: LpTxFlow[] = [];
  for (const [tx, ts] of byTx) {
    const net = new Map<string, number>();
    for (const t of ts) net.set(t.mint, (net.get(t.mint) ?? 0) + t.signed);
    const vals = [...net.values()].filter((v) => v !== 0);
    if (!vals.length) continue;
    const allIn = vals.every((v) => v > 0);
    const allOut = vals.every((v) => v < 0);
    if (!allIn && !allOut) continue;
    out.push({ tx, ts: ts[0].ts, kind: allIn ? 'deposit' : 'withdraw', amounts: Object.fromEntries([...net].map(([m, v]) => [m, Math.abs(v)])) });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

/** Relative difference |a − b| / max(|a|, |b|); 0 when both are 0. */
export function relDiff(a: number, b: number): number {
  const m = Math.max(Math.abs(a), Math.abs(b));
  return m === 0 ? 0 : Math.abs(a - b) / m;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
