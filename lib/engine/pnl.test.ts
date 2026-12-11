import { describe, expect, it } from 'vitest';
import { aggregateCoverage, costBasisCoverage, matchedPnl, parseTradeStats } from './pnl';

// Real rows from CoinGecko top_traders for MU (Backpack), fetched 2026-12-11 (data/spike/s_top_traders_mu.json).
const MU_ZERO_BUY = {
  realized_pnl_usd: '2930040.162173',
  average_buy_price_usd: '0.0',
  average_sell_price_usd: '831.4908001876',
  total_buy_count: 0,
  total_sell_count: 3627,
  total_buy_token_amount: '0.0',
  total_sell_token_amount: '3523.839544',
  total_buy_usd: '0.0',
  total_sell_usd: '2930040.162173',
};
const MU_INVENTORY_SELLER = {
  realized_pnl_usd: '2302844.592494',
  average_buy_price_usd: '944.1265655102',
  average_sell_price_usd: '820.6357268433',
  total_buy_count: 7944,
  total_sell_count: 10608,
  total_buy_token_amount: '2570.947106',
  total_sell_token_amount: '5763.999664',
  total_buy_usd: '2427299.461296',
  total_sell_usd: '4730144.053791',
};

describe('parseTradeStats', () => {
  it('parses CoinGecko string decimals into numbers', () => {
    const s = parseTradeStats(MU_INVENTORY_SELLER);
    expect(s.total_buy_token_amount).toBeCloseTo(2570.947106);
    expect(s.realized_pnl_usd).toBeCloseTo(2302844.592494);
    expect(s.total_sell_count).toBe(10608);
  });

  it('treats null fields as zero', () => {
    const s = parseTradeStats({ ...MU_ZERO_BUY, average_buy_price_usd: null, total_buy_token_amount: null });
    expect(s.average_buy_price_usd).toBe(0);
    expect(s.total_buy_token_amount).toBe(0);
  });
});

describe('matchedPnl', () => {
  it('is zero when the wallet never bought on a DEX (nothing to match)', () => {
    expect(matchedPnl(parseTradeStats(MU_ZERO_BUY))).toBe(0);
  });

  it('matches only min(bought, sold) at average prices — inventory seller loses money', () => {
    // 2570.947106 * (820.6357268433 - 944.1265655102) = -317,488.x
    expect(matchedPnl(parseTradeStats(MU_INVENTORY_SELLER))).toBeCloseTo(-317488.4, 0);
  });

  it('uses sold amount when the wallet sold less than it bought', () => {
    const s = parseTradeStats({ ...MU_INVENTORY_SELLER, total_buy_token_amount: '10', total_sell_token_amount: '4', average_buy_price_usd: '100', average_sell_price_usd: '110' });
    expect(matchedPnl(s)).toBeCloseTo(40);
  });
});

describe('costBasisCoverage', () => {
  it('is bought / sold tokens', () => {
    expect(costBasisCoverage(parseTradeStats(MU_INVENTORY_SELLER))).toBeCloseTo(2570.947106 / 5763.999664);
  });

  it('is 0 when nothing was bought but tokens were sold', () => {
    expect(costBasisCoverage(parseTradeStats(MU_ZERO_BUY))).toBe(0);
  });

  it('is capped at 1 when the wallet bought more than it sold', () => {
    const s = parseTradeStats({ ...MU_INVENTORY_SELLER, total_buy_token_amount: '10', total_sell_token_amount: '4' });
    expect(costBasisCoverage(s)).toBe(1);
  });

  it('is null when nothing was sold (no realized trades to cover)', () => {
    const s = parseTradeStats({ ...MU_INVENTORY_SELLER, total_sell_token_amount: '0' });
    expect(costBasisCoverage(s)).toBeNull();
  });
});

describe('aggregateCoverage', () => {
  it('is the sell-USD-weighted share of sold tokens that were bought on DEX', () => {
    const a = parseTradeStats({ ...MU_INVENTORY_SELLER, total_buy_token_amount: '1', total_sell_token_amount: '2', average_sell_price_usd: '100' });
    const b = parseTradeStats({ ...MU_INVENTORY_SELLER, total_buy_token_amount: '10', total_sell_token_amount: '10', average_sell_price_usd: '50' });
    // covered USD: 1*100 + 10*50 = 600; sold USD: 2*100 + 10*50 = 700
    expect(aggregateCoverage([a, b])).toBeCloseTo(600 / 700);
  });

  it('is null when nothing was sold across tokens', () => {
    const a = parseTradeStats({ ...MU_INVENTORY_SELLER, total_sell_token_amount: '0' });
    expect(aggregateCoverage([a])).toBeNull();
  });
});
