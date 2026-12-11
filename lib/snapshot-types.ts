import type { Flag, Sourced, StockTrade, WalletStatus } from './types';
import type { ScoreResult } from './engine/score';
import type { FlowSummary } from './engine/flows';
import type { LpStanceSummary, Stance } from './engine/lp';
import type { FollowStats } from './engine/followCost';
import type { LpScore } from './engine/lpScore';

export interface WrapperEntry {
  coin_id: string;
  symbol: string;
  name: string;
  issuer: string;
  issuer_name: string;
  mint: string;
  price_usd: Sourced;
  volume24h_solana_usd: Sourced;
  reserve_usd: Sourced;
  top_pool: { address: string; dex: string; reserve_usd: number } | null;
}

export interface LpPositionEntry {
  owner: string;
  pool: string;
  position: string;
  min_price: number;
  max_price: number;
  /** Pool's active price in the quote token (same units as min/max). */
  pool_active_price: number;
  quote_symbol: string;
  /** Range in USD: scaled by CoinGecko reference price / pool active price. Null if no reference. */
  min_price_usd: number | null;
  max_price_usd: number | null;
  is_out_of_range: boolean;
  stance: Stance;
  pnl_usd: number | null;
  pnl_pct: number | null;
  created_at: number | null;
  owner_status: WalletStatus | null;
}

export interface LpPoolEntry {
  address: string;
  name: string;
  mint: string;
  reserve_usd: Sourced;
  reference_price: Sourced;
  positions: LpPositionEntry[];
  owners_total: number;
  owners_checked: number;
  summary: LpStanceSummary;
  quote_symbol: string;
  fetched_at: string;
}

export interface StockEntry {
  rwa_id: string;
  ticker: string;
  name: string;
  asset_type: string;
  tokenized_market: {
    price_usd: Sourced;
    market_cap_usd: Sourced;
    volume24h_usd: Sourced;
    change24h_pct: Sourced;
    sparkline7d: Sourced<number[]>;
  };
  wrappers: WrapperEntry[];
  solana_volume24h_usd: Sourced;
  flows: FlowSummary | null;
  flows_source: Sourced<string>;
  qualified_wallets: string[];
  lp: LpPoolEntry[];
}

export interface FollowTradeEntry {
  tx: string;
  mint: string;
  side: 'buy' | 'sell';
  ts: number;
  leader_price: number;
  usd: number;
  /** follower entry price by delay (minutes) from CoinGecko token minute OHLCV; null = no candle. */
  entries: Record<string, number | null>;
  now_price: number;
  /** Both-sides reserve used for the slippage estimate (2 × CoinGecko total_reserve_in_usd). */
  reserve_usd: number | null;
}

export interface WalletEntry {
  address: string;
  labels: string[];
  status: WalletStatus;
  flags: Flag[];
  score: ScoreResult;
  seed_sources: string[];
  cg_reported_realized_total: Sourced;
  cg_reported_realized_stocks: Sourced;
  matched_pnl_stocks: Sourced;
  cost_basis_coverage: Sourced;
  stock_stats: Array<{
    mint: string;
    symbol: string;
    reported_realized_usd: number;
    matched_pnl_usd: number;
    coverage: number | null;
    buy_count: number;
    sell_count: number;
    buy_usd: number;
    sell_usd: number;
    buy_qty: number;
    sell_qty: number;
  }>;
  metrics: {
    closed_lots: Sourced;
    median_hold_seconds: Sourced;
    consistency: Sourced;
    active_span_days: Sourced;
    trades_per_active_day: Sourced;
    wrapper_arb_share: Sourced;
    trade_history_truncated: boolean;
  } | null;
  holdings: Sourced<Array<{ mint: string; symbol: string; balance: number; price_usd: number | null; value_usd: number | null }>> | null;
  transfers_in: Sourced<Array<{ mint: string; symbol: string; qty: number; count: number }>> | null;
  recent_trades: StockTrade[];
  follow: { trades: FollowTradeEntry[]; stats_by_delay: Record<string, FollowStats>; default_size_usd: number } | null;
  lp_positions: LpPositionEntry[];
}

export interface LpWalletEntry {
  address: string;
  score: LpScore;
  /** Status of the same address in the spot-trader set, if it was scored there. */
  trader_status: WalletStatus | null;
  pools: Array<{ pool: string; name: string; ticker: string; positions: number; closed: number; realized_pnl_usd: number; unrealized_pnl_usd: number; fees_usd: number }>;
  source_endpoint: string;
  fetched_at: string;
}

export interface Snapshot {
  version: 1;
  generated_at: string;
  config: Record<string, unknown>;
  calls: { coingecko: number; meteora: number; rpc: number };
  stocks: StockEntry[];
  wallets: Record<string, WalletEntry>;
  /** Meteora LPs in the tracked stock pools, scored on position history. Added by scripts/build-lp-leaderboard.ts. */
  lp_wallets?: Record<string, LpWalletEntry>;
  lp_wallets_meta?: { generated_at: string; pools: number; owners: number; meteora_calls: number; rpc_calls: number; errors: number };
  errors: Array<{ endpoint: string; status: number | string; message: string }>;
  notes: string[];
}
