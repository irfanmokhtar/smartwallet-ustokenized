import { describe, expect, it } from 'vitest';
import { formatRoute, routeHops } from './route';

const NVDAX = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

const step = (label: string, inputMint: string, outputMint: string, bps: number, percent = bps / 100) => ({
  swapInfo: { ammKey: 'x', label, inputMint, outputMint, inAmount: '1', outAmount: '1' },
  bps,
  percent,
});

describe('routeHops', () => {
  // Seen live on 2026-12-12 for a $100 NVDAx sell: shown flat it read "GoonFi V2 87.72%,
  // Meteora DLMM 12.28%, HumidiFi 100%" (sums to 200%). Jupiter's percent/bps is the share
  // within each hop, so the steps must be grouped by hop.
  const twoHop = [
    step('GoonFi V2', NVDAX, SOL, 8772),
    step('Meteora DLMM', NVDAX, SOL, 1228),
    step('HumidiFi', SOL, USDC, 10000),
  ];

  it('groups split steps into hops in route order', () => {
    expect(routeHops(twoHop)).toEqual([
      [{ label: 'GoonFi V2', pct: 87.72 }, { label: 'Meteora DLMM', pct: 12.28 }],
      [{ label: 'HumidiFi', pct: 100 }],
    ]);
  });

  it('formats hops with + inside a hop and → between hops', () => {
    expect(formatRoute(routeHops(twoHop))).toBe('GoonFi V2 87.72% + Meteora DLMM 12.28% → HumidiFi 100%');
  });

  it('handles a single direct step', () => {
    expect(formatRoute(routeHops([step('GoonFi V2', NVDAX, USDC, 10000)]))).toBe('GoonFi V2 100%');
  });

  it('falls back to percent when bps is missing', () => {
    const s = { ...step('Orca', NVDAX, USDC, 0, 100), bps: undefined };
    expect(routeHops([s])).toEqual([[{ label: 'Orca', pct: 100 }]]);
  });

  it('returns n/a for an empty or missing route', () => {
    expect(routeHops(undefined)).toEqual([]);
    expect(formatRoute([])).toBe('n/a');
  });
});
