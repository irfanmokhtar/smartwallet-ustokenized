import { SCORE } from '../../config/filters';
import type { Flag, WalletStatus } from '../types';

export interface ScoreInput {
  /** Matched PnL across tokenized stocks (USD). */
  matchedPnlUsd: number;
  /** CoinGecko's wallet-wide realized PnL on Solana; null when unavailable. */
  overallRealizedUsd: number | null;
  /** FIFO-closed lots on tokenized stocks within the lookback. */
  closedLots: number;
  activeSpanDays: number | null;
  /** Share of closed lots that were profitable. */
  consistency: number | null;
  flags: Flag[];
}

export interface ScoreComponent {
  key: 'matchedPnl' | 'consistency' | 'sample' | 'span' | 'overall';
  label: string;
  points: number;
  max: number;
  explain: string;
}

export interface ScoreResult {
  status: WalletStatus;
  total: number;
  components: ScoreComponent[];
  reasons: string[];
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const usd = (x: number) => `${x < 0 ? '-' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`;

/** Transparent 0–100 score plus a status label. No black box: every point is explained. */
export function scoreWallet(i: ScoreInput, cfg = SCORE): ScoreResult {
  const w = cfg.weights;
  const pnlFrac = i.matchedPnlUsd > 0 ? clamp01(Math.log10(1 + i.matchedPnlUsd) / Math.log10(1 + cfg.fullPnlUsd)) : 0;
  const components: ScoreComponent[] = [
    {
      key: 'matchedPnl',
      label: 'Matched PnL on tokenized stocks',
      points: r6(w.matchedPnl * pnlFrac),
      max: w.matchedPnl,
      explain: `${usd(i.matchedPnlUsd)} on DEX-matched volume (full credit at ${usd(cfg.fullPnlUsd)}, log scale; losses score 0).`,
    },
    {
      key: 'consistency',
      label: 'Consistency',
      points: r6(w.consistency * (i.consistency ?? 0)),
      max: w.consistency,
      explain: i.consistency === null ? 'n/a: no closed trades in the lookback window.' : `${Math.round(i.consistency * 100)}% of closed trades were profitable.`,
    },
    {
      key: 'sample',
      label: 'Sample size',
      points: r6(w.sample * clamp01(i.closedLots / cfg.fullSampleTrades)),
      max: w.sample,
      explain: `${i.closedLots} closed trades (full credit at ${cfg.fullSampleTrades}; minimum ${cfg.minClosedTrades} to qualify).`,
    },
    {
      key: 'span',
      label: 'Active span',
      points: r6(w.span * clamp01((i.activeSpanDays ?? 0) / cfg.fullSpanDays)),
      max: w.span,
      explain: i.activeSpanDays === null ? 'n/a: no stock trades in the lookback window.' : `${i.activeSpanDays.toFixed(1)} days between first and last stock trade (full credit at ${cfg.fullSpanDays}; minimum ${cfg.minActiveSpanDays}).`,
    },
    {
      key: 'overall',
      label: 'Overall wallet PnL (CoinGecko, reported)',
      points: i.overallRealizedUsd !== null && i.overallRealizedUsd > 0 ? w.overall : 0,
      max: w.overall,
      explain: i.overallRealizedUsd === null ? 'n/a: CoinGecko wallet PnL not available.' : `${usd(i.overallRealizedUsd)} realized across all Solana tokens, as reported by CoinGecko (may include transferred-in tokens at zero cost).`,
    },
  ];
  const total = r6(components.reduce((s, c) => s + c.points, 0));

  let status: WalletStatus;
  const reasons: string[] = [];
  if (i.flags.length) {
    status = 'flagged';
    reasons.push(...i.flags.map((f) => f.reason));
  } else if (i.closedLots < cfg.minClosedTrades || i.activeSpanDays === null || i.activeSpanDays < cfg.minActiveSpanDays) {
    status = 'unproven';
    if (i.closedLots < cfg.minClosedTrades) reasons.push(`Only ${i.closedLots} closed trades (minimum ${cfg.minClosedTrades}).`);
    if (i.activeSpanDays === null) reasons.push('No stock trades in the lookback window to measure an active span.');
    else if (i.activeSpanDays < cfg.minActiveSpanDays) reasons.push(`Active for ${i.activeSpanDays.toFixed(1)} days (minimum ${cfg.minActiveSpanDays}).`);
  } else if (i.matchedPnlUsd <= 0) {
    status = 'unprofitable';
    reasons.push(`Matched PnL on tokenized stocks is ${usd(i.matchedPnlUsd)}.`);
  } else {
    status = 'qualified';
    reasons.push(
      `Profitable on DEX-matched volume (${usd(i.matchedPnlUsd)}) over ${i.closedLots} closed trades and ${i.activeSpanDays.toFixed(0)} days` +
        (i.consistency !== null ? `, ${Math.round(i.consistency * 100)}% of them winners.` : '.'),
    );
  }
  return { status, total, components, reasons };
}
