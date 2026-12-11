import { describe, expect, it } from 'vitest';
import { classifyWallet, type FilterInput } from './filters';

const clean: FilterInput = {
  costBasisCoverage: 0.9,
  buyUsd: 10_000,
  sellUsd: 12_000,
  tradeCount: 40,
  tradesPerActiveDay: 3,
  medianHoldSeconds: 3 * 86400,
  wrapperArbShare: 0,
  labels: [],
};
const codes = (i: Partial<FilterInput>) => classifyWallet({ ...clean, ...i }).map((f) => f.code);

describe('classifyWallet', () => {
  it('returns no flags for an ordinary swing trader', () => {
    expect(classifyWallet(clean)).toEqual([]);
  });

  it('flags low cost-basis coverage (tokens arrived by transfer, not bought)', () => {
    expect(codes({ costBasisCoverage: 0.45 })).toEqual(['low_cost_basis']);
  });

  it('does not flag cost basis when coverage is unknown', () => {
    expect(codes({ costBasisCoverage: null })).toEqual([]);
  });

  it('flags two-sided market making: near-equal buy/sell USD with many trades', () => {
    expect(codes({ buyUsd: 1_000_000, sellUsd: 1_050_000, tradeCount: 5000 })).toEqual(['market_maker']);
  });

  it('does not flag balanced volume with few trades (a closed swing position)', () => {
    expect(codes({ buyUsd: 1_000, sellUsd: 1_000, tradeCount: 12 })).toEqual([]);
  });

  it('flags extreme trades per day', () => {
    expect(codes({ tradesPerActiveDay: 550 })).toEqual(['extreme_activity']);
  });

  it('flags very short median holding time', () => {
    expect(codes({ medianHoldSeconds: 40 })).toEqual(['short_hold']);
  });

  it('flags wrapper arbitrage', () => {
    expect(codes({ wrapperArbShare: 0.8 })).toEqual(['wrapper_arb']);
  });

  it('flags excluded CoinGecko labels', () => {
    expect(codes({ labels: ['LP'] })).toEqual(['excluded_label']);
  });

  it('explains each flag in plain words with the measured value', () => {
    const [f] = classifyWallet({ ...clean, tradesPerActiveDay: 550 });
    expect(f.reason).toMatch(/550/);
    expect(f.reason).toMatch(/100/);
  });
});
