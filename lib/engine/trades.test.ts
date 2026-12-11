import { describe, expect, it } from 'vitest';
import { activeSpanDays, fifoLots, medianHoldSeconds, mergeFills, normalizeTrade, profitableLotShare, tradesPerActiveDay } from './trades';
import type { StockTrade } from '../types';

const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MUX = 'XsMUx';
const MUON = 'MUon';
const MU = 'MUbp';
const underlying = new Map([
  [MUX, 'micron-technology'],
  [MUON, 'micron-technology'],
  [MU, 'micron-technology'],
]);

// Shape of a CoinGecko wallet-trades `attributes` object (data/spike/w_trades_6ug4s5.json).
const raw = (o: Record<string, unknown>) => ({
  pool_address: 'pool1',
  pool_dex: 'raydium-clmm',
  block_timestamp: '2026-12-07T20:53:00Z',
  tx_hash: 'tx1',
  kind: 'buy',
  from_token_address: USDC,
  to_token_address: MUX,
  from_token_amount: '400.0',
  to_token_amount: '0.55077148',
  price_from_in_usd: '0.99802631120585',
  price_to_in_usd: '724.820617949104',
  volume_in_usd: '399.210524482342',
  is_anomalous: false,
  ...o,
});

describe('normalizeTrade', () => {
  it('turns a USDC→stock swap into one buy leg', () => {
    const legs = normalizeTrade(raw({}), underlying);
    expect(legs).toHaveLength(1);
    expect(legs[0]).toMatchObject({ side: 'buy', mint: MUX, wrapper_swap: false, pool: 'pool1', tx: 'tx1' });
    expect(legs[0].qty).toBeCloseTo(0.55077148);
    expect(legs[0].price_usd).toBeCloseTo(724.8206);
    expect(legs[0].usd).toBeCloseTo(399.2105);
    expect(legs[0].ts).toBe(Date.parse('2026-12-07T20:53:00Z') / 1000);
  });

  it('turns a stock→USDC swap into one sell leg', () => {
    const legs = normalizeTrade(
      raw({ from_token_address: MUX, to_token_address: USDC, from_token_amount: '1', to_token_amount: '725', price_from_in_usd: '725', price_to_in_usd: '1', volume_in_usd: '725' }),
      underlying,
    );
    expect(legs).toEqual([expect.objectContaining({ side: 'sell', mint: MUX, qty: 1, price_usd: 725, usd: 725 })]);
  });

  it('marks a swap between two wrappers of the same stock as wrapper_swap on both legs', () => {
    const legs = normalizeTrade(
      raw({ from_token_address: MU, to_token_address: MUON, from_token_amount: '1', to_token_amount: '1', price_from_in_usd: '725', price_to_in_usd: '726', volume_in_usd: '725' }),
      underlying,
    );
    expect(legs.map((l) => [l.side, l.mint, l.wrapper_swap])).toEqual([
      ['sell', MU, true],
      ['buy', MUON, true],
    ]);
  });

  it('ignores trades that touch no tokenized stock', () => {
    expect(normalizeTrade(raw({ to_token_address: 'SoLmint' }), underlying)).toEqual([]);
  });

  it('drops anomalous trades', () => {
    expect(normalizeTrade(raw({ is_anomalous: true }), underlying)).toEqual([]);
  });
});

const t = (ts: number, side: 'buy' | 'sell', qty: number, price: number): StockTrade => ({
  ts, side, mint: MUX, qty, price_usd: price, usd: qty * price, pool: 'p', dex: 'd', tx: `${ts}`, wrapper_swap: false,
});

describe('fifoLots', () => {
  it('matches sells against the oldest buys first', () => {
    const lots = fifoLots([t(0, 'buy', 2, 100), t(10, 'buy', 2, 200), t(20, 'sell', 3, 150)]);
    expect(lots.closed).toEqual([
      { qty: 2, buy_ts: 0, sell_ts: 20, buy_price: 100, sell_price: 150 },
      { qty: 1, buy_ts: 10, sell_ts: 20, buy_price: 200, sell_price: 150 },
    ]);
    expect(lots.unmatchedSellQty).toBe(0);
    expect(lots.openQty).toBe(1);
  });

  it('counts sells with no prior buy as unmatched (tokens arrived by transfer)', () => {
    const lots = fifoLots([t(0, 'sell', 5, 100), t(10, 'buy', 1, 90), t(20, 'sell', 1, 95)]);
    expect(lots.unmatchedSellQty).toBe(5);
    expect(lots.closed).toHaveLength(1);
  });

  it('sorts by time before matching', () => {
    const lots = fifoLots([t(20, 'sell', 1, 150), t(0, 'buy', 1, 100)]);
    expect(lots.closed).toHaveLength(1);
  });
});

describe('lot metrics', () => {
  const lots = fifoLots([t(0, 'buy', 1, 100), t(60, 'sell', 1, 110), t(100, 'buy', 1, 100), t(400, 'sell', 1, 90), t(500, 'buy', 1, 100), t(1500, 'sell', 1, 120)]).closed;

  it('medianHoldSeconds is the median lot holding time', () => {
    expect(medianHoldSeconds(lots)).toBe(300); // holds: 60, 300, 1000
  });

  it('medianHoldSeconds is null with no closed lots', () => {
    expect(medianHoldSeconds([])).toBeNull();
  });

  it('profitableLotShare is the share of closed lots sold above their buy price', () => {
    expect(profitableLotShare(lots)).toBeCloseTo(2 / 3);
  });

  it('profitableLotShare is null with no closed lots', () => {
    expect(profitableLotShare([])).toBeNull();
  });
});

describe('activity metrics', () => {
  const day = 86400;
  const trades = [t(0, 'buy', 1, 1), t(100, 'sell', 1, 1), t(10 * day, 'buy', 1, 1), t(20 * day + 5, 'sell', 1, 1)];

  it('activeSpanDays is first-to-last trade in days', () => {
    expect(activeSpanDays(trades)).toBeCloseTo(20, 3);
  });

  it('tradesPerActiveDay divides trades by distinct UTC days with a trade', () => {
    expect(tradesPerActiveDay(trades)).toBeCloseTo(4 / 3);
  });

  it('both are null without trades', () => {
    expect(activeSpanDays([])).toBeNull();
    expect(tradesPerActiveDay([])).toBeNull();
  });
});

describe('mergeFills', () => {
  // Real AMC sell 2026-12-09: one transaction filled across three pools, reported as three trades.
  const base = { ts: 1796619563, side: 'sell' as const, mint: 'AMC1', pool: 'p', dex: 'd', tx: 'T1', wrapper_swap: false };
  const fills: StockTrade[] = [
    { ...base, usd: 260.7360925741613, price_usd: 3.4194979903185776, qty: 260.7360925741613 / 3.4194979903185776 },
    { ...base, usd: 1249.1403496709577, price_usd: 3.4102642911249528, qty: 1249.1403496709577 / 3.4102642911249528, pool: 'q' },
    { ...base, usd: 2015.2793853820226, price_usd: 3.408706074197275, qty: 2015.2793853820226 / 3.408706074197275, pool: 'r' },
  ];

  it('merges fills of one transaction into one trade at the volume-weighted price', () => {
    const [m, ...rest] = mergeFills(fills);
    expect(rest).toHaveLength(0);
    const usd = fills.reduce((a, f) => a + f.usd, 0);
    const qty = fills.reduce((a, f) => a + f.qty, 0);
    expect(m.usd).toBeCloseTo(usd, 9);
    expect(m.qty).toBeCloseTo(qty, 9);
    expect(m.price_usd).toBeCloseTo(usd / qty, 9);
    expect(m.tx).toBe('T1');
  });

  it('keeps different tokens or sides of the same transaction apart', () => {
    const out = mergeFills([fills[0], { ...fills[1], side: 'buy' }, { ...fills[2], mint: 'AMC2' }]);
    expect(out).toHaveLength(3);
  });
});
