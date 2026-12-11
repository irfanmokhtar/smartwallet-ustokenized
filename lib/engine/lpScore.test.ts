import { describe, expect, it } from 'vitest';
import { scoreLp, type LpPosition } from './lpScore';

const DAY = 86400;
const NOW = 1796995000;
// Real closed MU-USDC position (Meteora /positions/{pool}/pnl?status=all): $62.4k fees, +$204.8k PnL.
const realClosed: LpPosition = { isClosed: true, createdAt: 1795696169, closedAt: 1796431471, depositsUsd: 2561306.08, withdrawalsUsd: 2703692.79, feesUsd: 62434.4, pnlUsd: 204821.12 };
const open: LpPosition = { isClosed: false, createdAt: NOW - 3 * DAY, closedAt: null, depositsUsd: 1000, withdrawalsUsd: 0, feesUsd: 5, pnlUsd: 40 };
const closed = (pnl: number, daysAgo: number): LpPosition => ({ isClosed: true, createdAt: NOW - (daysAgo + 2) * DAY, closedAt: NOW - daysAgo * DAY, depositsUsd: 1000, withdrawalsUsd: 1000 + pnl, feesUsd: 3, pnlUsd: pnl });

describe('scoreLp', () => {
  it('separates realized (closed) from marked (open) PnL', () => {
    const r = scoreLp([realClosed, open], NOW);
    expect(r.realizedPnlUsd).toBeCloseTo(204821.12, 2);
    expect(r.unrealizedPnlUsd).toBeCloseTo(40, 6);
    expect(r.feesUsd).toBeCloseTo(62439.4, 2);
    expect(r.closed).toBe(1);
    expect(r.open).toBe(1);
  });

  it('is unproven with fewer than 3 closed positions, however profitable', () => {
    expect(scoreLp([realClosed, open], NOW).status).toBe('unproven');
  });

  it('is proven with enough closed positions, span and positive realized and total PnL', () => {
    const r = scoreLp([closed(50, 40), closed(-10, 30), closed(30, 5), open], NOW);
    expect(r.status).toBe('qualified');
    expect(r.winRate).toBeCloseTo(2 / 3, 9);
    expect(r.spanDays).toBeCloseTo(42, 6);
  });

  it('is unprofitable when realized PnL is not positive', () => {
    expect(scoreLp([closed(-50, 40), closed(10, 30), closed(5, 5)], NOW).status).toBe('unprofitable');
  });

  it('is unprofitable when open losses outweigh realized gains', () => {
    expect(scoreLp([closed(50, 40), closed(10, 30), closed(5, 5), { ...open, pnlUsd: -500 }], NOW).status).toBe('unprofitable');
  });

  it('scores components within their caps and totals them', () => {
    const r = scoreLp([closed(50, 40), closed(-10, 30), closed(30, 5)], NOW);
    for (const c of r.components) expect(c.points).toBeLessThanOrEqual(c.max);
    expect(r.total).toBeCloseTo(r.components.reduce((a, c) => a + c.points, 0), 6);
    expect(r.components.find((c) => c.key === 'winRate')!.points).toBeCloseTo(20, 6);
  });
});
