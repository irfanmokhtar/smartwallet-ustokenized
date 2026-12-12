/**
 * Concentrated-liquidity (Raydium CLMM, Orca Whirlpool) position maths and account/event decoding.
 * Pure: bytes in, numbers out. No I/O. Layouts verified against live mainnet accounts and
 * transactions on 2026-12-12 (see docs/lp-venues-research.md).
 */

export type ClmmVenue = 'raydium-clmm' | 'orca';

// ---------------- byte helpers ----------------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function b58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = '';
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = '1' + s;
  }
  return s;
}

const u64 = (b: Uint8Array, o: number): bigint => {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]);
  return v;
};
const u128 = (b: Uint8Array, o: number): bigint => (u64(b, o + 8) << 64n) | u64(b, o);
const i32 = (b: Uint8Array, o: number): number => new DataView(b.buffer, b.byteOffset + o, 4).getInt32(0, true);
const u16 = (b: Uint8Array, o: number): number => b[o] | (b[o + 1] << 8);
const key = (b: Uint8Array, o: number) => b58(b.subarray(o, o + 32));
const hex8 = (b: Uint8Array) => Array.from(b.subarray(0, 8), (x) => x.toString(16).padStart(2, '0')).join('');

// ---------------- account layouts ----------------

export interface ClmmPositionState {
  /** Position NFT mint (whoever holds it owns the position). */
  nftMint: string;
  pool: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
}

/** Raydium CLMM PersonalPositionState (281 bytes). */
export const RAYDIUM_POSITION_SIZE = 281;
export const RAYDIUM_POSITION_POOL_OFFSET = 41;
export function decodeRaydiumPosition(b: Uint8Array): ClmmPositionState {
  if (b.length !== RAYDIUM_POSITION_SIZE) throw new Error(`raydium position: expected ${RAYDIUM_POSITION_SIZE} bytes, got ${b.length}`);
  return { nftMint: key(b, 9), pool: key(b, 41), tickLower: i32(b, 73), tickUpper: i32(b, 77), liquidity: u128(b, 81) };
}

/** Orca Whirlpool Position (216 bytes). */
export const ORCA_POSITION_SIZE = 216;
export const ORCA_POSITION_POOL_OFFSET = 8;
export function decodeOrcaPosition(b: Uint8Array): ClmmPositionState {
  if (b.length !== ORCA_POSITION_SIZE) throw new Error(`orca position: expected ${ORCA_POSITION_SIZE} bytes, got ${b.length}`);
  return { nftMint: key(b, 40), pool: key(b, 8), liquidity: u128(b, 72), tickLower: i32(b, 88), tickUpper: i32(b, 92) };
}

export interface ClmmPoolState {
  mint0: string;
  mint1: string;
  decimals0: number | null;
  decimals1: number | null;
  sqrtPriceX64: bigint;
  tickCurrent: number;
}

/** Raydium CLMM PoolState (1544 bytes). Carries mint decimals itself. */
export function decodeRaydiumPool(b: Uint8Array): ClmmPoolState {
  if (b.length < 273) throw new Error('raydium pool: too short');
  return { mint0: key(b, 73), mint1: key(b, 105), decimals0: b[233], decimals1: b[234], sqrtPriceX64: u128(b, 253), tickCurrent: i32(b, 269) };
}

/** Orca Whirlpool (653 bytes). Decimals are not stored; fill them from the mint or the Orca API. */
export function decodeOrcaPool(b: Uint8Array): ClmmPoolState {
  if (b.length < 213) throw new Error('orca pool: too short');
  return { mint0: key(b, 101), mint1: key(b, 181), decimals0: null, decimals1: null, sqrtPriceX64: u128(b, 65), tickCurrent: i32(b, 81) };
}

export const orcaPoolFeeRate = (b: Uint8Array) => u16(b, 45) / 1e6;

// ---------------- events (Anchor "Program data:" logs) ----------------

/** sha256("event:<Name>")[0..8], hex. Checked against node:crypto in clmm.test.ts. */
export const EVENT_DISC = {
  raydium: {
    CreatePersonalPositionEvent: '641e57f9c4df9ace',
    IncreaseLiquidityEvent: '314f69d420221e54',
    DecreaseLiquidityEvent: '3ade563a44325538',
  },
  orca: {
    PositionOpened: 'edaff3e693756579',
    LiquidityIncreased: '1e0790b566fe9ba1',
    LiquidityDecreased: 'a601244770cab5ab',
  },
} as const;

export type ClmmEventKind = 'open' | 'increase' | 'decrease';

/** One liquidity change, in raw token units (token0/token1 of the pool). */
export interface ClmmEvent {
  kind: ClmmEventKind;
  /** Raydium: position NFT mint. Orca: position account. Null for Raydium open (event has no mint). */
  positionKey: string | null;
  pool: string | null;
  tickLower: number | null;
  tickUpper: number | null;
  /** Liquidity added (open/increase) or removed (decrease). */
  liquidity: bigint;
  /** Principal in (open/increase) or out (decrease). */
  amount0: bigint;
  amount1: bigint;
  /** Fees paid out with this event (Raydium decrease only; Orca pays fees in a separate instruction). */
  fee0: bigint;
  fee1: bigint;
}

/** Decode one base64 `Program data:` payload. Returns null for any other event (swaps etc.). */
export function decodeClmmEvent(venue: ClmmVenue, data: Uint8Array): ClmmEvent | null {
  if (data.length < 8) return null;
  const d = hex8(data);
  if (venue === 'raydium-clmm') {
    const E = EVENT_DISC.raydium;
    if (d === E.CreatePersonalPositionEvent && data.length >= 144)
      return { kind: 'open', positionKey: null, pool: key(data, 8), tickLower: i32(data, 104), tickUpper: i32(data, 108), liquidity: u128(data, 112), amount0: u64(data, 128), amount1: u64(data, 136), fee0: 0n, fee1: 0n };
    if (d === E.IncreaseLiquidityEvent && data.length >= 72)
      return { kind: 'increase', positionKey: key(data, 8), pool: null, tickLower: null, tickUpper: null, liquidity: u128(data, 40), amount0: u64(data, 56), amount1: u64(data, 64), fee0: 0n, fee1: 0n };
    if (d === E.DecreaseLiquidityEvent && data.length >= 88)
      return { kind: 'decrease', positionKey: key(data, 8), pool: null, tickLower: null, tickUpper: null, liquidity: u128(data, 40), amount0: u64(data, 56), amount1: u64(data, 64), fee0: u64(data, 72), fee1: u64(data, 80) };
    return null;
  }
  const E = EVENT_DISC.orca;
  // PositionOpened { whirlpool, position, tick_lower_index, tick_upper_index }: a marker, amounts come in LiquidityIncreased.
  if (d === E.PositionOpened && data.length >= 80)
    return { kind: 'open', positionKey: key(data, 40), pool: key(data, 8), tickLower: i32(data, 72), tickUpper: i32(data, 76), liquidity: 0n, amount0: 0n, amount1: 0n, fee0: 0n, fee1: 0n };
  if ((d === E.LiquidityIncreased || d === E.LiquidityDecreased) && data.length >= 112)
    return {
      kind: d === E.LiquidityIncreased ? 'increase' : 'decrease',
      positionKey: key(data, 40),
      pool: key(data, 8),
      tickLower: i32(data, 72),
      tickUpper: i32(data, 76),
      liquidity: u128(data, 80),
      amount0: u64(data, 96),
      amount1: u64(data, 104),
      fee0: 0n,
      fee1: 0n,
    };
  return null;
}

// ---------------- price & amount maths ----------------

/** token1 per token0, in human units. */
export function tickToPrice(tick: number, decimals0: number, decimals1: number): number {
  return Math.pow(1.0001, tick) * Math.pow(10, decimals0 - decimals1);
}

export function sqrtX64ToPrice(sqrtPriceX64: bigint, decimals0: number, decimals1: number): number {
  const s = Number(sqrtPriceX64) / 2 ** 64;
  return s * s * Math.pow(10, decimals0 - decimals1);
}

/**
 * Token amounts (raw units) held by `liquidity` between two ticks at the current sqrt price.
 * Standard Uniswap-v3 formulas; floating point is fine for display (relative error ~1e-12).
 */
export function amountsForLiquidity(liquidity: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number): { amount0: number; amount1: number } {
  const L = Number(liquidity);
  const sp = Number(sqrtPriceX64) / 2 ** 64;
  const sa = Math.pow(1.0001, tickLower / 2);
  const sb = Math.pow(1.0001, tickUpper / 2);
  if (L === 0) return { amount0: 0, amount1: 0 };
  if (sp <= sa) return { amount0: (L * (sb - sa)) / (sa * sb), amount1: 0 };
  if (sp >= sb) return { amount0: 0, amount1: L * (sb - sa) };
  return { amount0: (L * (sb - sp)) / (sp * sb), amount1: L * (sp - sa) };
}

/**
 * Range and current price expressed as "quote per stock", whichever side the stock is on.
 * If the stock is token1 the pool price (token1 per token0) is inverted, which swaps the ends.
 */
export function stockQuotePrices(
  tickLower: number,
  tickUpper: number,
  sqrtPriceX64: bigint,
  decimals0: number,
  decimals1: number,
  stockIsToken0: boolean,
): { min: number; max: number; current: number } {
  const lo = tickToPrice(tickLower, decimals0, decimals1);
  const hi = tickToPrice(tickUpper, decimals0, decimals1);
  const cur = sqrtX64ToPrice(sqrtPriceX64, decimals0, decimals1);
  return stockIsToken0 ? { min: lo, max: hi, current: cur } : { min: 1 / hi, max: 1 / lo, current: 1 / cur };
}

// ---------------- position history → PnL ----------------

export interface PricedFlow {
  ts: number;
  tx: string;
  kind: ClmmEventKind | 'fees';
  /** Human units. */
  amount0: number;
  amount1: number;
  /** USD at the time; null when no price candle covers ts. */
  usd: number | null;
}

export interface ClmmPositionResult {
  depositsUsd: number | null;
  withdrawalsUsd: number | null;
  feesUsd: number | null;
  /** Current value of the remaining liquidity (0 when closed). */
  valueUsd: number | null;
  /** withdrawals + fees + value − deposits. */
  pnlUsd: number | null;
  pnlPct: number | null;
  /** Deposited tokens valued at today's price, minus withdrawn tokens valued at today's price: what holding would be worth now. */
  hodlUsd: number | null;
  /** (value + withdrawn + fees, all at today's price) − deposited tokens at today's price. Isolates fees vs impermanent loss from the price move. */
  vsHodlUsd: number | null;
  /** Reason PnL is null. */
  naReason: string | null;
}

/**
 * PnL of one CLMM position from its priced flows. Same definition Meteora uses for DLMM
 * (withdrawals + fees + current value − deposits), so venues are comparable.
 * `complete` must be false if the history may miss the opening deposit: then PnL is n/a.
 */
export function clmmPositionPnl(
  flows: PricedFlow[],
  current: { amount0: number; amount1: number },
  priceNow: { p0: number | null; p1: number | null },
  complete: boolean,
): ClmmPositionResult {
  const sumUsd = (f: (x: PricedFlow) => boolean) => {
    let s = 0;
    for (const x of flows.filter(f)) {
      if (x.usd === null) return null;
      s += x.usd;
    }
    return s;
  };
  const deposits = sumUsd((x) => x.kind === 'open' || x.kind === 'increase');
  const withdrawals = sumUsd((x) => x.kind === 'decrease');
  const fees = sumUsd((x) => x.kind === 'fees');
  const { p0, p1 } = priceNow;
  const nowUsd = (a0: number, a1: number) => (p0 === null || p1 === null ? (a0 === 0 && a1 === 0 ? 0 : null) : a0 * p0 + a1 * p1);
  const value = nowUsd(current.amount0, current.amount1);

  const tok = (f: (x: PricedFlow) => boolean) => flows.filter(f).reduce((a, x) => ({ a0: a.a0 + x.amount0, a1: a.a1 + x.amount1 }), { a0: 0, a1: 0 });
  const dep = tok((x) => x.kind === 'open' || x.kind === 'increase');
  const wd = tok((x) => x.kind === 'decrease');
  const fe = tok((x) => x.kind === 'fees');
  const depNow = nowUsd(dep.a0, dep.a1);
  const outNow = nowUsd(wd.a0 + fe.a0 + current.amount0, wd.a1 + fe.a1 + current.amount1);
  const wdNow = nowUsd(wd.a0, wd.a1);

  let naReason: string | null = null;
  if (!complete) naReason = 'history incomplete: opening deposit not found in the scanned window';
  else if (deposits === null || withdrawals === null || fees === null) naReason = 'no CoinGecko price candle near one of the flows';
  else if (value === null) naReason = 'no current price for the pool tokens';
  const ok = naReason === null;
  const pnl = ok ? withdrawals! + fees! + value! - deposits! : null;
  return {
    depositsUsd: deposits,
    withdrawalsUsd: withdrawals,
    feesUsd: fees,
    valueUsd: value,
    pnlUsd: pnl,
    pnlPct: pnl !== null && deposits! > 0 ? (pnl / deposits!) * 100 : null,
    hodlUsd: complete && depNow !== null && wdNow !== null ? depNow - wdNow : null,
    vsHodlUsd: complete && depNow !== null && outNow !== null ? outNow - depNow : null,
    naReason,
  };
}

/** Sum of liquidity added minus removed. Equals on-chain liquidity when the history is complete. */
export function netLiquidity(events: { kind: ClmmEventKind | 'fees'; liquidity: bigint }[]): bigint {
  let n = 0n;
  for (const e of events) if (e.kind !== 'fees') n += e.kind === 'decrease' ? -e.liquidity : e.liquidity;
  return n;
}

// ---------------- transaction → flows ----------------

export interface RpcTokenBalance {
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}

export interface RpcTxLite {
  signature: string;
  blockTime: number;
  logs: string[];
  pre: RpcTokenBalance[];
  post: RpcTokenBalance[];
  /** All account keys of the transaction (static + loaded), when fetched. */
  keys?: string[];
}

export interface TxFlow {
  positionKey: string | null;
  kind: ClmmEventKind | 'fees';
  liquidity: bigint;
  amount0: bigint;
  amount1: bigint;
  tickLower: number | null;
  tickUpper: number | null;
  /** Fee amount could not be separated from a swap through the same pool in this tx. */
  mixed?: boolean;
}

const orcaTradedDisc = 'e1ca49af932ba096'; // sha256("event:Traded")[0..8]; whirlpool pubkey at offset 8

/**
 * Turn one transaction into per-position flows for one pool.
 * Raydium: open/increase/decrease events; fees ride on the decrease event.
 *   The open event has no NFT mint, so it is matched to the position NFT minted to `owner` in this tx.
 * Orca: increase/decrease events; fee claims (CollectFees) emit no event, so fees = what left the pool
 *   vaults beyond the decrease principal. If a swap hit the same pool in this tx, the fee is `mixed`.
 */
export function parseClmmTx(
  venue: ClmmVenue,
  tx: RpcTxLite,
  ctx: { pool: string; mint0: string; mint1: string; owner: string | null; positionHint?: string | null; candidates?: Set<string> },
): TxFlow[] {
  const out: TxFlow[] = [];
  let traded = false;
  for (const l of tx.logs) {
    if (!l.startsWith('Program data: ')) continue;
    const data = new Uint8Array(Buffer.from(l.slice(14), 'base64'));
    if (venue === 'orca' && hex8(data) === orcaTradedDisc && data.length >= 40 && key(data, 8) === ctx.pool) traded = true;
    const e = decodeClmmEvent(venue, data);
    if (!e) continue;
    if (e.pool && e.pool !== ctx.pool) continue;
    let positionKey = e.positionKey;
    if (venue === 'raydium-clmm' && e.kind === 'open') {
      const preMints = new Set(tx.pre.filter((b) => b.owner === ctx.owner).map((b) => b.mint));
      const minted = tx.post.filter((b) => b.owner === ctx.owner && b.uiTokenAmount.decimals === 0 && b.uiTokenAmount.amount === '1' && !preMints.has(b.mint));
      positionKey = minted.length === 1 ? minted[0].mint : null;
    }
    out.push({ positionKey, kind: e.kind, liquidity: e.liquidity, amount0: e.amount0, amount1: e.amount1, tickLower: e.tickLower, tickUpper: e.tickUpper });
    if (e.fee0 > 0n || e.fee1 > 0n) out.push({ positionKey, kind: 'fees', liquidity: 0n, amount0: e.fee0, amount1: e.fee1, tickLower: null, tickUpper: null });
  }
  if (venue === 'orca' && tx.logs.some((l) => /Instruction: CollectFees(V2)?$/.test(l))) {
    const vault = (list: RpcTokenBalance[], mint: string) => list.filter((b) => b.owner === ctx.pool && b.mint === mint).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n);
    const left0 = vault(tx.pre, ctx.mint0) - vault(tx.post, ctx.mint0);
    const left1 = vault(tx.pre, ctx.mint1) - vault(tx.post, ctx.mint1);
    const ev = out.filter((x) => x.kind !== 'fees');
    const net = (f: (x: TxFlow) => bigint) => ev.reduce((a, x) => a + (x.kind === 'decrease' ? f(x) : -f(x)), 0n);
    const fee0 = left0 - net((x) => x.amount0);
    const fee1 = left1 - net((x) => x.amount1);
    // CollectFees emits no event: take the position from a decrease in the same tx, the caller's hint,
    // or the single known position of this owner in this pool whose account the tx touched.
    const touched = tx.keys && ctx.candidates ? tx.keys.filter((k) => ctx.candidates!.has(k)) : [];
    const positionKey = ev.find((x) => x.kind === 'decrease')?.positionKey ?? ctx.positionHint ?? (touched.length === 1 ? touched[0] : null);
    out.push({ positionKey, kind: 'fees', liquidity: 0n, amount0: fee0 > 0n ? fee0 : 0n, amount1: fee1 > 0n ? fee1 : 0n, tickLower: null, tickUpper: null, mixed: traded });
  }
  return out;
}
