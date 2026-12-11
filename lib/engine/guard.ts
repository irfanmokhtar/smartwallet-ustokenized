import { GUARD } from '../../config/filters';
import { fmtDuration } from '../format';

const USDC_DECIMALS = 6;

/** USD per stock token implied by a Jupiter quote (USDC in on a buy, USDC out on a sell). */
export function impliedPriceUsd(side: 'buy' | 'sell', inAmount: string, outAmount: string, stockDecimals: number): number | null {
  const stockRaw = Number(side === 'buy' ? outAmount : inAmount);
  const usdcRaw = Number(side === 'buy' ? inAmount : outAmount);
  if (!(stockRaw > 0)) return null;
  return usdcRaw / 10 ** USDC_DECIMALS / (stockRaw / 10 ** stockDecimals);
}

export interface GuardInput {
  side: 'buy' | 'sell';
  inAmount: string;
  outAmount: string;
  stockDecimals: number;
  referencePriceUsd: number | null;
  referencePriceAgeSec: number | null;
  /** Jupiter priceImpact, in percent (e.g. -0.17). */
  priceImpactPct: number | null;
  snapshotAgeSec: number;
}

export interface GuardCheck {
  key: 'price_deviation' | 'price_impact' | 'price_age' | 'snapshot_age';
  label: string;
  value: number | null;
  limit: number;
  unit: '%' | 's';
  pass: boolean;
  /** Blocking checks stop the swap; non-blocking ones only warn. */
  blocking: boolean;
  explain: string;
}

export interface GuardResult {
  pass: boolean;
  impliedPriceUsd: number | null;
  checks: GuardCheck[];
}

export function evaluateGuard(i: GuardInput, cfg = GUARD): GuardResult {
  const implied = impliedPriceUsd(i.side, i.inAmount, i.outAmount, i.stockDecimals);
  const dev = implied !== null && i.referencePriceUsd ? Math.abs(implied / i.referencePriceUsd - 1) * 100 : null;
  const impact = i.priceImpactPct === null ? null : Math.abs(i.priceImpactPct);
  const checks: GuardCheck[] = [
    {
      key: 'price_deviation',
      label: 'Quote vs CoinGecko price',
      value: dev,
      limit: cfg.maxPriceDeviationPct,
      unit: '%',
      pass: dev !== null && dev <= cfg.maxPriceDeviationPct,
      blocking: true,
      explain: dev === null ? 'No CoinGecko reference price, so the quote cannot be checked.' : `Jupiter quote is ${dev.toFixed(2)}% from the CoinGecko onchain price.`,
    },
    {
      key: 'price_impact',
      label: 'Price impact',
      value: impact,
      limit: cfg.maxSlippagePct,
      unit: '%',
      pass: impact !== null && impact <= cfg.maxSlippagePct,
      blocking: true,
      explain: impact === null ? 'Jupiter did not report price impact.' : `This size moves the price ${impact.toFixed(2)}%.`,
    },
    {
      key: 'price_age',
      label: 'Reference price age',
      value: i.referencePriceAgeSec,
      limit: cfg.maxPriceAgeSec,
      unit: 's',
      pass: i.referencePriceAgeSec !== null && i.referencePriceAgeSec <= cfg.maxPriceAgeSec,
      blocking: true,
      explain: i.referencePriceAgeSec === null ? 'Reference price time unknown.' : `CoinGecko price fetched ${Math.round(i.referencePriceAgeSec)}s ago.`,
    },
    {
      key: 'snapshot_age',
      label: 'Wallet data age',
      value: i.snapshotAgeSec,
      limit: cfg.maxSnapshotAgeSec,
      unit: 's',
      pass: i.snapshotAgeSec <= cfg.maxSnapshotAgeSec,
      blocking: false,
      explain: `The wallet moves you are following were collected ${fmtDuration(i.snapshotAgeSec)} ago.`,
    },
  ];
  return { pass: checks.every((c) => c.pass || !c.blocking), impliedPriceUsd: implied, checks };
}
