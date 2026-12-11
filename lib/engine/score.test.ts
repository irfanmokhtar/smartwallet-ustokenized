import { describe, expect, it } from 'vitest';
import { scoreWallet, type ScoreInput } from './score';

const good: ScoreInput = {
  matchedPnlUsd: 100_000,
  overallRealizedUsd: 5_000,
  closedLots: 25,
  activeSpanDays: 30,
  consistency: 0.6,
  flags: [],
};

describe('scoreWallet', () => {
  it('qualifies a profitable wallet with enough sample and span', () => {
    expect(scoreWallet(good).status).toBe('qualified');
  });

  it('adds up a transparent breakdown: pnl 40 + consistency 18 + sample 7.5 + span 5 + overall 5', () => {
    const s = scoreWallet(good);
    expect(s.components.map((c) => [c.key, c.points])).toEqual([
      ['matchedPnl', 40],
      ['consistency', 18],
      ['sample', 7.5],
      ['span', 5],
      ['overall', 5],
    ]);
    expect(s.total).toBeCloseTo(75.5);
  });

  it('scores matched PnL on a log scale below the full-credit level', () => {
    const s = scoreWallet({ ...good, matchedPnlUsd: 1_000 });
    const pnl = s.components.find((c) => c.key === 'matchedPnl')!;
    expect(pnl.points).toBeCloseTo((40 * Math.log10(1001)) / Math.log10(100_001), 5);
  });

  it('gives zero PnL points for a loss', () => {
    expect(scoreWallet({ ...good, matchedPnlUsd: -500 }).components[0].points).toBe(0);
  });

  it('labels a wallet below the minimum closed trades as unproven, never qualified', () => {
    const s = scoreWallet({ ...good, closedLots: 9 });
    expect(s.status).toBe('unproven');
    expect(s.reasons.join(' ')).toMatch(/9 closed trades/);
  });

  it('labels a wallet with too short an active span as unproven', () => {
    expect(scoreWallet({ ...good, activeSpanDays: 10 }).status).toBe('unproven');
    expect(scoreWallet({ ...good, activeSpanDays: null }).status).toBe('unproven');
  });

  it('labels a proven wallet that lost money on matched volume as unprofitable', () => {
    expect(scoreWallet({ ...good, matchedPnlUsd: -1 }).status).toBe('unprofitable');
  });

  it('flags override everything else', () => {
    const s = scoreWallet({ ...good, flags: [{ code: 'extreme_activity', reason: 'x' }] });
    expect(s.status).toBe('flagged');
    expect(s.reasons).toContain('x');
  });

  it('gives no overall-PnL points when CoinGecko overall PnL is missing, and says so', () => {
    const s = scoreWallet({ ...good, overallRealizedUsd: null });
    const o = s.components.find((c) => c.key === 'overall')!;
    expect(o.points).toBe(0);
    expect(o.explain).toMatch(/n\/a/);
  });
});
