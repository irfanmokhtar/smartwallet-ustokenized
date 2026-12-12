import { describe, expect, it } from 'vitest';
import { carryForwardLp, rebuildLpWallets } from './lpMerge';
import type { LpPoolRecord } from '../snapshot-types';

const pos = (isClosed: boolean, pnlUsd: number, createdAt: number) => ({ isClosed, createdAt, closedAt: isClosed ? createdAt + 86400 : null, depositsUsd: 1000, withdrawalsUsd: isClosed ? 1000 + pnlUsd : 0, feesUsd: 10, pnlUsd });
const rec = (venue: LpPoolRecord['venue'], pool: string, positions: LpPoolRecord['positions'], at = '2026-12-12T00:00:00Z'): LpPoolRecord => ({ venue, pool, name: `${pool}/USDC`, ticker: 'X', positions, source_endpoint: `src:${venue}`, fetched_at: at });

describe('rebuildLpWallets', () => {
  it('scores an owner once across venues and keeps per-pool venue rows', () => {
    const t = 1_790_000_000;
    const out = rebuildLpWallets(
      {
        meteora: { A: [rec('meteora', 'M1', [pos(true, 50, t), pos(true, 20, t + 86400 * 10)])] },
        'raydium-clmm': { A: [rec('raydium-clmm', 'R1', [pos(true, 30, t + 86400 * 20), pos(false, -5, t + 86400 * 25)], '2026-12-12T01:00:00Z')], B: [rec('raydium-clmm', 'R1', [pos(false, 1, t)])] },
      },
      (o) => (o === 'A' ? 'qualified' : null),
      t + 86400 * 30,
    );
    expect(Object.keys(out).sort()).toEqual(['A', 'B']);
    const a = out.A;
    expect(a.score.closed).toBe(3);
    expect(a.score.realizedPnlUsd).toBe(100);
    expect(a.score.unrealizedPnlUsd).toBe(-5);
    expect(a.pools.map((p) => [p.venue, p.pool, p.closed, p.realized_pnl_usd])).toEqual([
      ['meteora', 'M1', 2, 70],
      ['raydium-clmm', 'R1', 1, 30],
    ]);
    expect(a.trader_status).toBe('qualified');
    expect(a.source_endpoint).toBe('2 venues: meteora, raydium-clmm');
    expect(a.fetched_at).toBe('2026-12-12T01:00:00Z');
  });

  it('skips owners with no positions', () => {
    expect(rebuildLpWallets({ orca: { C: [rec('orca', 'O1', [])] } }, () => null, 0)).toEqual({});
  });
});

describe('carryForwardLp', () => {
  const lp = (venue: LpPoolRecord['venue'] | undefined, address: string) => ({ venue, address }) as any;
  const snap = (stockLp: any[], walletLp: any[], extra: Record<string, unknown> = {}) =>
    ({ stocks: [{ ticker: 'NVDA', lp: stockLp }], wallets: { W: { lp_positions: walletLp } }, notes: [], ...extra }) as any;

  it("keeps the new Meteora data and yesterday's Raydium/Orca data", () => {
    const prev = snap([lp(undefined, 'M-old'), lp('raydium-clmm', 'R'), lp('orca', 'O')], [{ venue: 'orca', position: 'p1' }, { position: 'm-old' }], {
      lp_coverage: { fetched_at: 'y' },
      lp_method_check: { generated_at: 'y' },
      lp_wallets_meta: { generated_at: 'y', venues: { orca: { positions: 5 } } },
      notes: ['clmm-lp: added y', 'other note'],
    });
    const next = carryForwardLp(prev, snap([lp('meteora', 'M-new')], [{ venue: 'meteora', position: 'm-new' }]));
    expect(next.stocks[0].lp.map((p: any) => p.address)).toEqual(['M-new', 'R', 'O']);
    expect(next.wallets.W.lp_positions.map((p: any) => p.position)).toEqual(['m-new', 'p1']);
    expect(next.lp_coverage).toEqual({ fetched_at: 'y' });
    expect(next.lp_method_check).toEqual({ generated_at: 'y' });
    expect(next.lp_wallets_meta?.venues).toEqual({ orca: { positions: 5 } });
    expect(next.notes).toEqual(['clmm-lp: added y']);
  });

  it('does nothing without a previous snapshot', () => {
    const next = snap([lp('meteora', 'M')], []);
    expect(carryForwardLp(null, next).stocks[0].lp).toHaveLength(1);
  });
});
