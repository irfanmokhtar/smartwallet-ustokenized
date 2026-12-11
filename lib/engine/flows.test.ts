import { describe, expect, it } from 'vitest';
import { netFlows, type WalletTrade } from './flows';

const H = 3600;
const NOW = 1_800_000_000;
const under = new Map([
  ['MU', 'micron'],
  ['MUx', 'micron'],
  ['NVDAx', 'nvidia'],
]);
const tr = (wallet: string, mint: string, side: 'buy' | 'sell', usd: number, ageH: number, wrapper_swap = false): WalletTrade => ({
  wallet, mint, side, usd, ts: NOW - ageH * H, qty: 1, price_usd: usd, pool: 'p', dex: 'd', tx: `${wallet}${ageH}${side}`, wrapper_swap,
});

describe('netFlows', () => {
  const trades = [
    tr('A', 'MU', 'buy', 1000, 1),
    tr('B', 'MUx', 'buy', 500, 2),
    tr('B', 'MUx', 'sell', 200, 30),
    tr('C', 'MU', 'sell', 100, 24 * 8), // outside 7d
    tr('A', 'NVDAx', 'sell', 300, 5),
    tr('D', 'MU', 'sell', 999, 3, true), // wrapper swap: not a directional flow
  ];
  const f = netFlows(trades, under, NOW);

  it('aggregates net USD per underlying across wrappers for 24h and 7d', () => {
    expect(f.micron.net24h).toBe(1500);
    expect(f.micron.net7d).toBe(1300);
    expect(f.nvidia.net24h).toBe(-300);
  });

  it('counts distinct wallets so one whale does not look like consensus', () => {
    expect(f.micron.wallets24h).toBe(2);
    expect(f.micron.wallets7d).toBe(2);
    expect(f.micron.buyers7d).toBe(2);
    expect(f.micron.sellers7d).toBe(1);
  });

  it('splits 7d net flow per wrapper mint', () => {
    expect(f.micron.perWrapper7d).toEqual({ MU: 1000, MUx: 300 });
  });

  it('ignores wrapper-to-wrapper swaps and trades outside 7d', () => {
    expect(f.micron.trades7d).toBe(3);
  });
});
