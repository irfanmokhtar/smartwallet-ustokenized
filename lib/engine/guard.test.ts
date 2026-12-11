import { describe, expect, it } from 'vitest';
import { evaluateGuard, impliedPriceUsd } from './guard';

// Real Jupiter /swap/v2/order quote 2026-12-11: 100 USDC -> 0.79238874 NVDAx (8 decimals),
// priceImpact -0.173 (percent). CoinGecko onchain price for NVDAx at the same time: $126.6088.
const base = {
  side: 'buy' as const,
  inAmount: '100000000',
  outAmount: '79238874',
  stockDecimals: 8,
  referencePriceUsd: 126.6088173174,
  referencePriceAgeSec: 4,
  priceImpactPct: -0.1729609135380854,
  snapshotAgeSec: 3600,
};

describe('impliedPriceUsd', () => {
  it('is USDC paid per stock token on a buy', () => {
    expect(impliedPriceUsd('buy', '100000000', '79238874', 8)).toBeCloseTo(100 / 0.79238874, 6);
  });
  it('is USDC received per stock token on a sell', () => {
    expect(impliedPriceUsd('sell', '79238874', '99500000', 8)).toBeCloseTo(99.5 / 0.79238874, 6);
  });
  it('is null when the stock amount is zero', () => {
    expect(impliedPriceUsd('buy', '100000000', '0', 8)).toBeNull();
  });
});

describe('evaluateGuard', () => {
  it('passes the real NVDAx quote (0.32% off CoinGecko, 0.17% impact)', () => {
    const g = evaluateGuard(base);
    expect(g.pass).toBe(true);
    expect(g.checks.find((c) => c.key === 'price_deviation')!.value).toBeCloseTo(0.3224, 3);
  });

  it('blocks when the quote is more than 1.5% away from the CoinGecko price', () => {
    const g = evaluateGuard({ ...base, referencePriceUsd: 120 });
    expect(g.pass).toBe(false);
    expect(g.checks.find((c) => c.key === 'price_deviation')!.pass).toBe(false);
  });

  it('blocks when price impact exceeds the slippage limit, whatever its sign', () => {
    expect(evaluateGuard({ ...base, priceImpactPct: -1.2 }).pass).toBe(false);
  });

  it('blocks when the reference price is missing or stale', () => {
    expect(evaluateGuard({ ...base, referencePriceUsd: null }).pass).toBe(false);
    expect(evaluateGuard({ ...base, referencePriceAgeSec: 301 }).pass).toBe(false);
  });

  it('only warns (does not block) when the snapshot is older than a day', () => {
    const g = evaluateGuard({ ...base, snapshotAgeSec: 90_000 });
    const c = g.checks.find((x) => x.key === 'snapshot_age')!;
    expect(c.pass).toBe(false);
    expect(c.blocking).toBe(false);
    expect(g.pass).toBe(true);
  });
});
