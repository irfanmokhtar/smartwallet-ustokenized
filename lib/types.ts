/** A number (or value) with provenance. Every figure shown in the UI is one of these. */
export interface Sourced<T = number> {
  value: T | null;
  /** CoinGecko/Meteora/RPC endpoint path, or "computed: fn(inputs…)". */
  source_endpoint: string;
  /** ISO time the underlying data was fetched. */
  fetched_at: string;
  /** Present when value is null: why it's missing. */
  na_reason?: string;
}

/** Per-token buy/sell stats as returned by CoinGecko top_traders and wallet PnL token_stats. */
export interface TokenTradeStats {
  total_buy_token_amount: number;
  total_sell_token_amount: number;
  average_buy_price_usd: number;
  average_sell_price_usd: number;
  total_buy_count: number;
  total_sell_count: number;
  total_buy_usd: number;
  total_sell_usd: number;
  /** CoinGecko's own figure, kept for comparison. */
  realized_pnl_usd: number;
}

/** A wallet trade normalised to one tokenized-stock leg. */
export interface StockTrade {
  ts: number; // unix seconds
  side: 'buy' | 'sell';
  mint: string;
  qty: number;
  price_usd: number;
  usd: number;
  pool: string;
  dex: string;
  tx: string;
  /** Counter-token is another wrapper of the same underlying (wrapper arbitrage). */
  wrapper_swap: boolean;
}

/** OHLCV candle: [ts, open, high, low, close, volume]. */
export type Candle = [number, number, number, number, number, number];

export type WalletStatus = 'qualified' | 'unproven' | 'flagged' | 'unprofitable';

export interface Flag {
  code: 'low_cost_basis' | 'market_maker' | 'extreme_activity' | 'short_hold' | 'wrapper_arb' | 'excluded_label';
  reason: string;
}
