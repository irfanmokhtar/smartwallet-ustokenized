import type { Flag, Sourced, StockTrade, WalletStatus } from './types';
import type { ScoreResult } from './engine/score';
import type { FlowSummary } from './engine/flows';
import type { LpStanceSummary, Stance } from './engine/lp';
import type { FollowStats } from './engine/followCost';
import type { LpPosition, LpScore } from './engine/lpScore';
import type { ClmmPositionResult } from './engine/clmm';
import type { LotTuple, Verdict, VerdictLabel } from './engine/evidence';
import type { EVIDENCE } from '../config/filters';

/** LP venues we read positions from. */
export type LpVenue = 'meteora' | 'raydium-clmm' | 'orca';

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
  /** Absent = meteora (older snapshots). */
  venue?: LpVenue;
  /** Current USD value of the position (CLMM venues; computed from on-chain liquidity). */
  value_usd?: number | null;
  /** Key into LpDetail.clmm_positions (data/snapshot/lp-detail.json) for the full history. */
  detail_id?: string;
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
  /** Absent = meteora (older snapshots). */
  venue?: LpVenue;
  /** CLMM venues: open positions with liquidity > 0, and how many of them were read in detail (largest by value). */
  positions_total?: number;
  positions_checked?: number;
  /** CLMM venues: value of all open positions vs the ones read. */
  open_value_usd?: number | null;
  checked_value_usd?: number | null;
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
  /** FIFO-closed lots on tokenized stocks in the trade lookback (wrapper swaps excluded). Absent in older snapshots. */
  lots?: LotTuple[];
  /** Luck test, out-of-sample check and verdict (lib/walletEvidence.ts). Absent in older snapshots. */
  evidence?: WalletEvidence | null;
}

export interface WalletEvidence {
  luck: { share_nonpositive: Sourced; top_lot_share: Sourced; lots: number };
  oos: { first_pnl_usd: Sourced; last_pnl_usd: Sourced; first_lots: number; last_lots: number };
  /** Proven wallets with follow data only. */
  verdict: (Verdict & { delay_min: number; source_endpoint: string; fetched_at: string }) | null;
}

export interface EvidenceSummary {
  /** UNIX seconds: lots sold before this are the earlier period. */
  split_ts: number;
  source_endpoint: string;
  fetched_at: string;
  oos: { wallets: number; profitable_first: number; stayed_profitable: number };
  verdicts: Record<VerdictLabel, number>;
  /** One verdict over every proven wallet's followed trades pooled ("is following proven wallets worth it?"). */
  group?: (Verdict & { wallets: number; delay_min: number; source_endpoint: string; fetched_at: string }) | null;
  /** Thresholds these figures were computed with (render from this, not the live config). */
  config: typeof EVIDENCE;
}

export interface LpWalletEntry {
  address: string;
  score: LpScore;
  /** Status of the same address in the spot-trader set, if it was scored there. */
  trader_status: WalletStatus | null;
  pools: Array<{ pool: string; name: string; ticker: string; positions: number; closed: number; realized_pnl_usd: number; unrealized_pnl_usd: number; fees_usd: number; venue?: LpVenue; source_endpoint?: string }>;
  source_endpoint: string;
  fetched_at: string;
}

/** One LP's positions in one pool, as read from one venue. Input to the cross-venue LP score. */
export interface LpPoolRecord {
  venue: LpVenue;
  pool: string;
  name: string;
  ticker: string;
  positions: LpPosition[];
  source_endpoint: string;
  fetched_at: string;
}

export interface ClmmFlowEntry {
  ts: number;
  tx: string;
  kind: 'open' | 'increase' | 'decrease' | 'fees';
  /** Human units of the stock and the quote token. */
  stock: number;
  quote: number;
  usd: number | null;
  /** Fee figure could not be separated from a swap in the same tx. */
  mixed?: boolean;
}

/** Full history of one Raydium CLMM / Orca position, reconstructed from on-chain events. */
export interface ClmmPositionDetail {
  id: string;
  venue: 'raydium-clmm' | 'orca';
  pool: string;
  pool_name: string;
  ticker: string;
  stock_mint: string;
  stock_symbol: string;
  quote_symbol: string;
  owner: string;
  /** Raydium: position NFT mint. Orca: position account. */
  position: string;
  status: 'open' | 'closed';
  min_price: number | null;
  max_price: number | null;
  min_price_usd: number | null;
  max_price_usd: number | null;
  current: { stock: number; quote: number };
  flows: ClmmFlowEntry[];
  /** Opening deposit found, history not truncated, and Σ liquidity changes = on-chain liquidity (0 if closed). */
  complete: boolean;
  completeness_note: string;
  result: ClmmPositionResult;
  /** How this position was found. */
  found_via: 'open position account (RPC getProgramAccounts)' | 'owner transfers (CoinGecko /wallets/{address}/transfers)';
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
  lp_wallets_meta?: { generated_at: string; pools: number; owners: number; meteora_calls: number; rpc_calls: number; errors: number; venues?: Partial<Record<LpVenue, { generated_at: string; pools: number; owners: number; positions: number; closed_found: number; complete: number; calls: Record<string, number>; errors: number }>> };
  /** Transfer-based LP history checked against Meteora's own accounting (scripts/validate-lp-method.ts). */
  lp_method_check?: {
    generated_at: string;
    pairs: number;
    positions: number;
    open_found: number;
    close_found: number;
    compared: number;
    amount_median_diff: number | null;
    amount_p90_diff: number | null;
    amount_within_1pct: number | null;
    usd_median_diff: number | null;
    usd_p90_diff: number | null;
    examples: Array<Record<string, unknown>>;
    calls: { coingecko: number; meteora: number };
    errors: number;
    source_endpoint: string;
  };
  /** Stock LP liquidity by venue (CoinGecko pools), for the coverage line. */
  lp_coverage?: { fetched_at: string; source_endpoint: string; by_venue: Record<string, { pools: number; reserve_usd: number }> };
  /** Out-of-sample population line and verdict counts (lib/walletEvidence.ts). */
  evidence_summary?: EvidenceSummary;
  errors: Array<{ endpoint: string; status: number | string; message: string }>;
  notes: string[];
}

/**
 * Bulky LP detail, kept out of latest.json so pages that don't need it don't parse it:
 * data/snapshot/lp-detail.json. Read by /lp/[address] and the LP scripts only.
 */
export interface LpDetail {
  generated_at: string;
  /** Per-venue LP position records by owner; lp_wallets is rebuilt from the union of all venues. */
  lp_sources: Partial<Record<LpVenue, Record<string, LpPoolRecord[]>>>;
  /** Raydium CLMM / Orca position histories (scripts/build-clmm-lp.ts). */
  clmm_positions: Record<string, ClmmPositionDetail>;
}
