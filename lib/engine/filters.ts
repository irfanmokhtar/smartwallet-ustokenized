import { FILTERS } from '../../config/filters';
import type { Flag } from '../types';

export interface FilterInput {
  costBasisCoverage: number | null;
  buyUsd: number;
  sellUsd: number;
  tradeCount: number;
  tradesPerActiveDay: number | null;
  medianHoldSeconds: number | null;
  wrapperArbShare: number | null;
  labels: string[];
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmt = (x: number) => (x >= 100 ? Math.round(x).toString() : x.toFixed(1));

/** Bot / market-maker / unverifiable-PnL flags, each with a plain-words reason. */
export function classifyWallet(i: FilterInput, cfg = FILTERS): Flag[] {
  const flags: Flag[] = [];
  if (i.costBasisCoverage !== null && i.costBasisCoverage < cfg.minCostBasisCoverage) {
    flags.push({
      code: 'low_cost_basis',
      reason: `Only ${pct(i.costBasisCoverage)} of the tokenized stock it sold was bought on a DEX (minimum ${pct(cfg.minCostBasisCoverage)}). The rest arrived by transfer (mint, exchange withdrawal or bridge), so its profit can't be checked from onchain trades.`,
    });
  }
  const vol = i.buyUsd + i.sellUsd;
  if (vol > 0 && i.tradeCount >= cfg.mmMinTrades && Math.abs(i.buyUsd - i.sellUsd) / vol <= cfg.mmBalanceTolerance) {
    flags.push({
      code: 'market_maker',
      reason: `Buys and sells are within ${pct(Math.abs(i.buyUsd - i.sellUsd) / vol)} of each other over ${i.tradeCount} trades (market-making threshold: within ${pct(cfg.mmBalanceTolerance)} and at least ${cfg.mmMinTrades} trades).`,
    });
  }
  if (i.tradesPerActiveDay !== null && i.tradesPerActiveDay > cfg.maxTradesPerDay) {
    flags.push({
      code: 'extreme_activity',
      reason: `${fmt(i.tradesPerActiveDay)} trades per active day (limit ${cfg.maxTradesPerDay}). That pace looks automated.`,
    });
  }
  if (i.medianHoldSeconds !== null && i.medianHoldSeconds < cfg.minMedianHoldSeconds) {
    flags.push({
      code: 'short_hold',
      reason: `Median holding time is ${Math.round(i.medianHoldSeconds)} s (minimum ${cfg.minMedianHoldSeconds} s). Positions are flipped too fast for a human to follow.`,
    });
  }
  if (i.wrapperArbShare !== null && i.wrapperArbShare > cfg.maxWrapperArbShare) {
    flags.push({
      code: 'wrapper_arb',
      reason: `${pct(i.wrapperArbShare)} of its stock trades swap one wrapper of a stock for another wrapper of the same stock (limit ${pct(cfg.maxWrapperArbShare)}). That's arbitrage, not a view on the stock.`,
    });
  }
  const bad = i.labels.filter((l) => (cfg.excludedLabels as readonly string[]).includes(l));
  if (bad.length) {
    flags.push({ code: 'excluded_label', reason: `CoinGecko labels this address "${bad.join(', ')}" (a liquidity pool vault, not a trader).` });
  }
  return flags;
}
