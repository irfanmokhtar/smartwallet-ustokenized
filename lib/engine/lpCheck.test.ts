import { describe, expect, it } from 'vitest';
import { lpTxFlows, median, relDiff } from './lpCheck';

describe('lpTxFlows', () => {
  it('keeps one-direction transactions and drops swaps', () => {
    const f = lpTxFlows([
      // Real shape: opening a single-sided position sends only the stock into the pool.
      { tx: 'open', ts: 10, mint: 'SPCX', signed: 500 },
      // A swap: USDC in, SPCX out.
      { tx: 'swap', ts: 20, mint: 'USDC', signed: 1000 },
      { tx: 'swap', ts: 20, mint: 'SPCX', signed: -7 },
      // Withdrawal plus fee, both tokens out of the pool (real: 164.62253 SPCX + 12,159.456734 USDC).
      { tx: 'close', ts: 30, mint: 'SPCX', signed: -164.62253 },
      { tx: 'close', ts: 30, mint: 'USDC', signed: -12159.456734 },
    ]);
    expect(f).toEqual([
      { tx: 'open', ts: 10, kind: 'deposit', amounts: { SPCX: 500 } },
      { tx: 'close', ts: 30, kind: 'withdraw', amounts: { SPCX: 164.62253, USDC: 12159.456734 } },
    ]);
  });
});

describe('relDiff / median', () => {
  it('works on simple cases', () => {
    expect(relDiff(100, 99)).toBeCloseTo(0.01, 9);
    expect(relDiff(0, 0)).toBe(0);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
