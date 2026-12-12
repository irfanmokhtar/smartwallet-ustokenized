import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import fx from './__fixtures__/clmm.json';
import txfx from './__fixtures__/clmm-tx.json';
import {
  EVENT_DISC,
  amountsForLiquidity,
  clmmPositionPnl,
  decodeClmmEvent,
  decodeOrcaPool,
  decodeOrcaPosition,
  decodeRaydiumPool,
  decodeRaydiumPosition,
  netLiquidity,
  parseClmmTx,
  sqrtX64ToPrice,
  stockQuotePrices,
  tickToPrice,
  type PricedFlow,
} from './clmm';

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const POOL = 'FjuBy7jjf9DXj9d3R7cHpvcnoFW2iQxf7F7P3vqx4Jza';
const SPCX = 'SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

describe('event discriminators', () => {
  it('equal sha256("event:<Name>")[0..8]', () => {
    for (const group of Object.values(EVENT_DISC))
      for (const [name, hex] of Object.entries(group)) expect(createHash('sha256').update(`event:${name}`).digest().subarray(0, 8).toString('hex')).toBe(hex);
  });
});

describe('Raydium CLMM decoding (real SPCX/USDC accounts)', () => {
  const pool = decodeRaydiumPool(bytes(fx.raydium_pool));
  const pos = decodeRaydiumPosition(bytes(fx.raydium_position));

  it('reads pool mints, decimals and a price matching the Raydium API (143.68 USDC)', () => {
    expect(pool.mint0).toBe(SPCX);
    expect(pool.mint1).toBe(USDC);
    expect([pool.decimals0, pool.decimals1]).toEqual([6, 6]);
    expect(sqrtX64ToPrice(pool.sqrtPriceX64, 6, 6)).toBeCloseTo(143.689, 2);
    expect(tickToPrice(pool.tickCurrent, 6, 6)).toBeCloseTo(143.689, 1);
  });

  it('reads the position pool, ticks and liquidity', () => {
    expect(pos.pool).toBe(POOL);
    expect([pos.tickLower, pos.tickUpper]).toEqual([49320, 50940]);
    expect(pos.liquidity).toBe(18916147666n);
  });

  it('decodes the opening event (500 SPCX single-sided) and a decrease with its fee', () => {
    const open = decodeClmmEvent('raydium-clmm', bytes(fx.raydium_create_event.data))!;
    expect(open).toMatchObject({ kind: 'open', pool: POOL, tickLower: 49320, tickUpper: 50940, liquidity: 75664590665n, amount0: 500000000n, amount1: 0n });
    const dec = decodeClmmEvent('raydium-clmm', bytes(fx.raydium_decrease_event.data))!;
    expect(dec).toMatchObject({ kind: 'decrease', positionKey: pos.nftMint, liquidity: 37832295333n, amount0: 164622530n, amount1: 12158276062n, fee0: 0n, fee1: 1180672n });
  });

  it('returns null for unrelated payloads', () => {
    expect(decodeClmmEvent('raydium-clmm', new Uint8Array(120))).toBeNull();
  });
});

describe('Orca Whirlpool decoding (real TSLA/USDC accounts)', () => {
  it('reads pool sqrt price and tick matching the Orca API', () => {
    const p = decodeOrcaPool(bytes(fx.orca_pool));
    expect(p.sqrtPriceX64).toBe(345136956444268288290n);
    expect(p.tickCurrent).toBe(58583);
    expect(p.mint0).toBe('TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S');
    expect(p.mint1).toBe(USDC);
    expect(sqrtX64ToPrice(p.sqrtPriceX64, 6, 6)).toBeCloseTo(350.06, 1);
  });
  it('decodes PositionOpened as an open marker for the position (amounts come in LiquidityIncreased)', () => {
    expect(decodeClmmEvent('orca', bytes(fx.orca_open_event.data))).toMatchObject({ kind: 'open', positionKey: fx.orca_open_event.position, pool: '4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3', tickLower: 58208, tickUpper: 59232, liquidity: 0n, amount0: 0n, amount1: 0n });
  });
  it('decodes LiquidityIncreased / LiquidityDecreased for the right position and range', () => {
    const inc = decodeClmmEvent('orca', bytes(fx.orca_increase_event.data))!;
    expect(inc).toMatchObject({ kind: 'increase', positionKey: fx.orca_increase_event.position, pool: '4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3', tickLower: 58208, tickUpper: 59232, liquidity: 884376n, amount0: 1149n, amount1: 434394n });
    const dec = decodeClmmEvent('orca', bytes(fx.orca_decrease_event.data))!;
    expect(dec).toMatchObject({ kind: 'decrease', positionKey: fx.orca_decrease_event.position, tickLower: 57520, tickUpper: 62064, liquidity: 10816767979n, amount0: 60000000n, amount1: 22470641585n });
  });
  it('reads a position', () => {
    const q = decodeOrcaPosition(bytes(fx.orca_position));
    expect(q.pool).toBe('4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3');
    expect([q.tickLower, q.tickUpper]).toEqual([58208, 59232]);
    expect(q.liquidity).toBe(884376n);
  });
});

describe('amountsForLiquidity', () => {
  const sqrtAt = (tick: number) => BigInt(Math.round(Math.pow(1.0001, tick / 2) * 2 ** 64));
  it('is all token0 below the range and all token1 above it', () => {
    const below = amountsForLiquidity(1_000_000n, sqrtAt(-100), 0, 100);
    expect(below.amount1).toBe(0);
    expect(below.amount0).toBeGreaterThan(0);
    const above = amountsForLiquidity(1_000_000n, sqrtAt(200), 0, 100);
    expect(above.amount0).toBe(0);
    expect(above.amount1).toBeCloseTo(1_000_000 * (Math.pow(1.0001, 50) - 1), 6);
  });
  it('reproduces the real opening deposit: liquidity 75,664,590,665 over [49320, 50940] below price = 500 SPCX', () => {
    // At open, price was below the range, so the position held only SPCX (token0).
    const a = amountsForLiquidity(75664590665n, sqrtAt(49000), 49320, 50940);
    expect(a.amount1).toBe(0);
    expect(a.amount0 / 1e6).toBeCloseTo(500, 0);
  });
});

describe('stockQuotePrices', () => {
  it('inverts and swaps the range ends when the stock is token1', () => {
    const asToken0 = stockQuotePrices(100, 200, BigInt(Math.round(Math.pow(1.0001, 75) * 2 ** 64)), 6, 6, true);
    const asToken1 = stockQuotePrices(100, 200, BigInt(Math.round(Math.pow(1.0001, 75) * 2 ** 64)), 6, 6, false);
    expect(asToken1.min).toBeCloseTo(1 / asToken0.max, 12);
    expect(asToken1.max).toBeCloseTo(1 / asToken0.min, 12);
    expect(asToken1.current).toBeCloseTo(1 / asToken0.current, 12);
  });
});

describe('clmmPositionPnl', () => {
  const f = (kind: PricedFlow['kind'], a0: number, a1: number, usd: number | null): PricedFlow => ({ ts: 0, tx: 't', kind, amount0: a0, amount1: a1, usd });

  it('PnL = withdrawals + fees + current value − deposits, and vs-hold isolates fees and IL', () => {
    // Deposit 10 stock at $100 = $1000. Price now $120. Position now 4 stock + 600 USDC (sold 6 on the way up at ~$100).
    const r = clmmPositionPnl([f('open', 10, 0, 1000), f('fees', 0, 30, 30)], { amount0: 4, amount1: 600 }, { p0: 120, p1: 1 }, true);
    expect(r.valueUsd).toBe(1080);
    expect(r.pnlUsd).toBe(30 + 1080 - 1000);
    expect(r.pnlPct).toBeCloseTo(11, 6);
    expect(r.hodlUsd).toBe(1200);
    expect(r.vsHodlUsd).toBe(1080 + 30 - 1200); // −90: fees did not cover the IL
    expect(r.naReason).toBeNull();
  });

  it('closed position: value 0, PnL from flows only', () => {
    const r = clmmPositionPnl([f('open', 0, 500, 500), f('decrease', 1, 410, 510), f('fees', 0, 5, 5)], { amount0: 0, amount1: 0 }, { p0: 95, p1: 1 }, true);
    expect(r.pnlUsd).toBe(15);
  });

  it('is n/a (with reason) when the opening deposit may be missing', () => {
    const r = clmmPositionPnl([f('decrease', 1, 0, 100)], { amount0: 0, amount1: 0 }, { p0: 100, p1: 1 }, false);
    expect(r.pnlUsd).toBeNull();
    expect(r.naReason).toMatch(/history incomplete/);
  });

  it('is n/a when a flow has no price', () => {
    const r = clmmPositionPnl([f('open', 1, 0, null)], { amount0: 1, amount1: 0 }, { p0: 100, p1: 1 }, true);
    expect(r.pnlUsd).toBeNull();
    expect(r.naReason).toMatch(/price candle/);
  });
});

describe('netLiquidity', () => {
  it('matches the real position: 75,664,590,665 − 37,832,295,333 − 18,916,147,666 = on-chain 18,916,147,666', () => {
    expect(
      netLiquidity([
        { kind: 'open', liquidity: 75664590665n },
        { kind: 'decrease', liquidity: 37832295333n },
        { kind: 'decrease', liquidity: 0n },
        { kind: 'decrease', liquidity: 18916147666n },
      ]),
    ).toBe(18916147666n);
  });
});

describe('parseClmmTx (real transactions)', () => {
  const R = { pool: POOL, mint0: SPCX, mint1: USDC, owner: txfx.raydium_open.tx.post.find((b) => b.uiTokenAmount.decimals === 0)?.owner ?? null };
  const nft = decodeRaydiumPosition(bytes(fx.raydium_position)).nftMint;

  it('Raydium open: matches the opening event to the NFT minted to the owner in the same tx', () => {
    expect(parseClmmTx('raydium-clmm', txfx.raydium_open.tx, R)).toEqual([
      { positionKey: nft, kind: 'open', liquidity: 75664590665n, amount0: 500000000n, amount1: 0n, tickLower: 49320, tickUpper: 50940 },
    ]);
  });

  it('Raydium decrease: principal and the fee paid with it become two flows', () => {
    const f = parseClmmTx('raydium-clmm', txfx.raydium_decrease.tx, R);
    expect(f.map((x) => [x.kind, x.positionKey, x.amount0, x.amount1])).toEqual([
      ['decrease', nft, 164622530n, 12158276062n],
      ['fees', nft, 0n, 1180672n],
    ]);
  });

  it('Orca CollectFeesV2 (no event): fee = what left the pool vaults (579 TSLA raw, 219,248 USDC raw)', () => {
    const O = { pool: '4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3', mint0: 'TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S', mint1: USDC, owner: null, positionHint: txfx.orca_collect.position };
    expect(parseClmmTx('orca', txfx.orca_collect.tx, O)).toEqual([
      { positionKey: txfx.orca_collect.position, kind: 'fees', liquidity: 0n, amount0: 579n, amount1: 219248n, tickLower: null, tickUpper: null, mixed: false },
    ]);
  });

  it('Orca CollectFees without a hint: attributed to the one known position whose account the tx touched', () => {
    const base = { pool: '4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3', mint0: 'TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S', mint1: USDC, owner: null };
    const pos = txfx.orca_collect.position;
    const other = 'So11111111111111111111111111111111111111112'; // a known position of the owner that this tx did not touch
    expect(parseClmmTx('orca', txfx.orca_collect.tx, { ...base, candidates: new Set([pos, other]) })[0].positionKey).toBe(pos);
    // Two touched candidates → ambiguous → not attributed.
    const touched2 = txfx.orca_collect.tx.keys.find((k: string) => k !== pos) as string;
    expect(parseClmmTx('orca', txfx.orca_collect.tx, { ...base, candidates: new Set([pos, touched2]) })[0].positionKey).toBeNull();
    // No account keys → not attributed.
    const { keys: _k, ...noKeys } = txfx.orca_collect.tx;
    expect(parseClmmTx('orca', noKeys, { ...base, candidates: new Set([pos]) })[0].positionKey).toBeNull();
  });
});
