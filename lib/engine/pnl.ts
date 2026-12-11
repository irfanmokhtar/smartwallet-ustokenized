import type { TokenTradeStats } from '../types';

type Raw = Record<string, unknown>;
const n = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));

/** Parse a CoinGecko top_traders row or wallet-PnL token_stats row (string decimals) into numbers. */
export function parseTradeStats(r: Raw): TokenTradeStats {
  return {
    total_buy_token_amount: n(r.total_buy_token_amount),
    total_sell_token_amount: n(r.total_sell_token_amount),
    average_buy_price_usd: n(r.average_buy_price_usd),
    average_sell_price_usd: n(r.average_sell_price_usd),
    total_buy_count: n(r.total_buy_count),
    total_sell_count: n(r.total_sell_count),
    total_buy_usd: n(r.total_buy_usd),
    total_sell_usd: n(r.total_sell_usd),
    realized_pnl_usd: n(r.realized_pnl_usd),
  };
}

/**
 * PnL on DEX volume that can actually be matched: min(bought, sold) × (avg sell − avg buy).
 * Tokens sold without a DEX buy (arrived by transfer) are excluded instead of being given zero cost.
 */
export function matchedPnl(s: TokenTradeStats): number {
  const q = Math.min(s.total_buy_token_amount, s.total_sell_token_amount);
  if (q <= 0) return 0;
  return q * (s.average_sell_price_usd - s.average_buy_price_usd);
}

/** Share of sold tokens that were bought on DEX (capped at 1). Null when nothing was sold. */
export function costBasisCoverage(s: TokenTradeStats): number | null {
  if (s.total_sell_token_amount <= 0) return null;
  return Math.min(1, s.total_buy_token_amount / s.total_sell_token_amount);
}

/** Sell-USD-weighted coverage across tokens. Null when nothing was sold. */
export function aggregateCoverage(stats: TokenTradeStats[]): number | null {
  let covered = 0;
  let sold = 0;
  for (const s of stats) {
    covered += Math.min(s.total_buy_token_amount, s.total_sell_token_amount) * s.average_sell_price_usd;
    sold += s.total_sell_token_amount * s.average_sell_price_usd;
  }
  return sold > 0 ? covered / sold : null;
}
