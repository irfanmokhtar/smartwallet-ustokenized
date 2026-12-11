import { describe, expect, it } from 'vitest';
import { lpStanceSummary, rangeStance } from './lp';

describe('rangeStance', () => {
  // Real MU-USDC DLMM positions, Meteora /positions/{pool}/pnl, 2026-12-11 (poolActivePrice 724.32).
  it('is "above" when the whole range sits above price (stock-side liquidity, sells into a rise)', () => {
    expect(rangeStance(856.68, 981.35, 724.32)).toBe('above');
  });
  it('is "around" when price is inside the range', () => {
    expect(rangeStance(698.73, 948.58, 724.32)).toBe('around');
  });
  it('is "below" when the whole range sits below price (USDC-side liquidity, buys a dip)', () => {
    expect(rangeStance(600, 700, 724.32)).toBe('below');
  });
});

describe('lpStanceSummary', () => {
  it('counts distinct owners per stance and total liquidity positions', () => {
    const s = lpStanceSummary(
      [
        { owner: 'A', minPrice: 856, maxPrice: 981 },
        { owner: 'A', minPrice: 860, maxPrice: 990 },
        { owner: 'B', minPrice: 698, maxPrice: 948 },
        { owner: 'C', minPrice: 600, maxPrice: 700 },
      ],
      724.32,
    );
    expect(s).toEqual({ positions: 4, owners: 3, above: 1, around: 1, below: 1 });
  });
});
