/**
 * Raydium CLMM + Orca Whirlpool LPs in the tracked tokenized-stock pools, with full position history.
 *
 *   npm run snapshot:clmm            (after npm run snapshot and npm run snapshot:lp)
 *   npm run snapshot:clmm -- --dry   (pool selection only)
 *   options: --venue=raydium-clmm|orca  --pools=N (per stock & venue)  --positions=N (per pool)
 *
 * Pipeline (all maths in lib/engine/clmm.ts, pure and unit-tested):
 *   1. CoinGecko /tokens/{mint}/pools → Raydium CLMM / Orca pools, stock vs USDC/USDT/SOL, ≥ $10k
 *   2. RPC getAccountInfo(pool) → price; getProgramAccounts → every open position (range, liquidity)
 *   3. Largest positions by current value: owner = holder of the position NFT (RPC)
 *   4. RPC getSignaturesForAddress(position) + getTransaction → decoded program events
 *      (open / increase / decrease + fees) = complete per-position history
 *   5. Closed positions: CoinGecko /wallets/{owner}/transfers with the pool as counterparty
 *      → those txs → decoded events grouped by position
 *   6. USD at each flow from CoinGecko token hourly OHLCV; current prices from CoinGecko token_price
 *   7. Score every LP across Meteora + Raydium + Orca (lib/engine/lpMerge.ts)
 * Writes into data/snapshot/latest.json. Public data only; the CoinGecko key stays in .env.local.
 */
import { config as loadEnv } from 'dotenv';
import { redactRpc, rpcEndpoint } from '../lib/rpcEndpoint';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readLpDetail, writeLpDetail } from '../lib/lpDetailFile';
import { transferWindows, type TimeWindow } from '../lib/engine/windows';
import { cg, describeCgError } from '../lib/coingecko';
import {
  ORCA_POSITION_POOL_OFFSET,
  ORCA_POSITION_SIZE,
  RAYDIUM_POSITION_POOL_OFFSET,
  RAYDIUM_POSITION_SIZE,
  amountsForLiquidity,
  clmmPositionPnl,
  decodeOrcaPool,
  decodeOrcaPosition,
  decodeRaydiumPool,
  decodeRaydiumPosition,
  netLiquidity,
  parseClmmTx,
  stockQuotePrices,
  type ClmmPoolState,
  type ClmmPositionState,
  type ClmmVenue,
  type PricedFlow,
  type RpcTxLite,
  type TxFlow,
} from '../lib/engine/clmm';
import { lpStanceSummary, rangeStance, rangeToUsd } from '../lib/engine/lp';
import { priceAt } from '../lib/engine/followCost';
import { rebuildLpWallets } from '../lib/engine/lpMerge';
import type { LpPosition } from '../lib/engine/lpScore';
import type { Candle } from '../lib/types';
import type { ClmmFlowEntry, ClmmPositionDetail, LpPoolEntry, LpPoolRecord, LpPositionEntry, Snapshot, StockEntry } from '../lib/snapshot-types';

loadEnv({ path: '.env.local' });

// ---------------- knobs ----------------
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const DRY = process.argv.includes('--dry');
const VENUES: ClmmVenue[] = arg('venue') ? [arg('venue') as ClmmVenue] : ['raydium-clmm', 'orca'];
const POOLS_PER_STOCK_VENUE = Number(arg('pools') ?? 2);
const MIN_RESERVE = 10_000;
const MAX_POSITIONS_PER_POOL = Number(arg('positions') ?? 40);
const LOOKBACK_DAYS = 120; // closed-position search window (CoinGecko transfers, 30-day chunks)
const MAX_TRANSFER_PAGES = 3; // per owner, token and 30-day window
const MAX_CLOSED_TX_PER_OWNER = 150;
const MAX_SIGS = 1000; // one page of getSignaturesForAddress per position
const OHLCV_MAX_PAGES = 8; // hourly, 1000 per page ≈ 41 days each
const PRICE_MAX_GAP_SEC = 12 * 3600;

const PATH = 'data/snapshot/latest.json';
const NETWORK = 'solana';
const RPC_EP = rpcEndpoint();
const RPC = RPC_EP.url;
const PROGRAM: Record<ClmmVenue, string> = { 'raydium-clmm': 'CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK', orca: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc' };
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const SPL_TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const QUOTES: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  So11111111111111111111111111111111111111112: 'SOL',
};
const POOL_LINK: Record<ClmmVenue, string> = { 'raydium-clmm': 'Raydium CLMM', orca: 'Orca Whirlpool' };

// ---------------- plumbing ----------------
const client = cg();
const calls = { coingecko: 0, rpc: 0 };
const errors: Snapshot['errors'] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = (gap: number) => {
  let last = 0;
  return async () => {
    const w = last + gap - Date.now();
    if (w > 0) await sleep(w);
    last = Date.now();
  };
};
const cgGate = gate(250);
// Public mainnet RPC allows ~100 req/10 s per IP and 40/10 s per method: start ≤4 calls/s, 4 in flight.
// A keyed RPC (HELIUS_API_KEY or SNAPSHOT_RPC_URL; Helius free: 10 req/s) gets ≤8 calls/s, 8 in flight.
const PUBLIC_RPC = !RPC_EP.keyed;
const rpcGate = gate(PUBLIC_RPC ? 250 : 125);
const RPC_WORKERS = PUBLIC_RPC ? 4 : 8;

/** Run fn over items with at most n in flight; results in input order. */
async function pmap<T, R>(items: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
const nowIso = () => new Date().toISOString();
const log = (...a: unknown[]) => console.log(...a);

async function call<T>(endpoint: string, fn: () => Promise<T>): Promise<T | null> {
  await cgGate();
  calls.coingecko++;
  try {
    return await fn();
  } catch (err) {
    errors.push({ endpoint, ...describeCgError(err) });
    return null;
  }
}

async function rpc<T = any>(method: string, params: unknown[]): Promise<T | null> {
  const ATTEMPTS = 5;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    await rpcGate();
    calls.rpc++;
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
      if (r.status === 401 || r.status === 403) {
        console.error(`${RPC_EP.label} rejected the request (HTTP ${r.status}); check the RPC key. Stopping, snapshot not written.`);
        process.exit(1);
      }
      // Helius answers 429 with a plain-text body, so check the status before parsing JSON.
      if ((r.status === 429 || r.status >= 500) && attempt < ATTEMPTS - 1) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      const j: any = await r.json();
      if (j.error) {
        if (j.error.code === 429 && attempt < ATTEMPTS - 1) {
          await sleep(3000 * (attempt + 1));
          continue;
        }
        errors.push({ endpoint: `rpc ${method}`, status: j.error.code ?? 'rpc', message: redactRpc(String(j.error.message), RPC_EP).slice(0, 200) });
        return null;
      }
      return j.result as T;
    } catch (err) {
      if (attempt < ATTEMPTS - 1) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      errors.push({ endpoint: `rpc ${method}`, status: 'error', message: redactRpc(String(err), RPC_EP).slice(0, 200) });
      return null;
    }
  }
  return null;
}

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const human = (raw: bigint | number, dec: number) => Number(raw) / 10 ** dec;

// ---------------- 1. pools ----------------
interface PoolPick {
  venue: ClmmVenue;
  address: string;
  name: string;
  ticker: string;
  stockMint: string;
  stockSymbol: string;
  quoteMint: string;
  quoteSymbol: string;
  reserve: number;
  at: string;
}

async function pickPools(stocks: StockEntry[]) {
  const picks: PoolPick[] = [];
  const coverage: Record<string, { pools: number; reserve_usd: number }> = {};
  const seen = new Set<string>();
  const at = nowIso();
  for (const s of stocks) {
    const cands: PoolPick[] = [];
    for (const w of s.wrappers) {
      const r: any = await call('/onchain/networks/solana/tokens/{mint}/pools', () => client.onchain.networks.tokens.pools.get(w.mint, { network: NETWORK } as any));
      for (const p of r?.data ?? []) {
        const a = p.attributes;
        const dex = String(p.relationships?.dex?.data?.id ?? 'unknown');
        const reserve = Number(a.reserve_in_usd ?? 0);
        if (!seen.has(a.address)) {
          seen.add(a.address);
          const c = (coverage[dex] ??= { pools: 0, reserve_usd: 0 });
          c.pools++;
          c.reserve_usd += reserve;
        }
        if (!(VENUES as string[]).includes(dex)) continue;
        const base = String(p.relationships?.base_token?.data?.id ?? '').replace(/^solana_/, '');
        const quote = String(p.relationships?.quote_token?.data?.id ?? '').replace(/^solana_/, '');
        const other = base === w.mint ? quote : quote === w.mint ? base : null;
        if (!other || !QUOTES[other] || reserve < MIN_RESERVE) continue;
        if (cands.some((x) => x.address === a.address)) continue;
        cands.push({ venue: dex as ClmmVenue, address: a.address, name: a.name, ticker: s.ticker, stockMint: w.mint, stockSymbol: w.symbol, quoteMint: other, quoteSymbol: QUOTES[other], reserve, at });
      }
    }
    for (const v of VENUES) picks.push(...cands.filter((c) => c.venue === v).sort((a, b) => b.reserve - a.reserve).slice(0, POOLS_PER_STOCK_VENUE));
  }
  return { picks, coverage: { fetched_at: at, source_endpoint: '/onchain/networks/solana/tokens/{mint}/pools (page 1, top 20 per wrapper, de-duplicated)', by_venue: coverage } };
}

// ---------------- prices ----------------
async function pricesNow(mints: string[]) {
  const out = new Map<string, number>();
  for (let i = 0; i < mints.length; i += 30) {
    const batch = mints.slice(i, i + 30);
    const r: any = await call('/onchain/simple/networks/solana/token_price/{addresses}', () => client.onchain.simple.networks.tokenPrice.getAddresses(batch.join(','), { network: NETWORK } as any));
    for (const [k, v] of Object.entries(r?.data?.attributes?.token_prices ?? {})) if (v !== null && Number.isFinite(Number(v))) out.set(k, Number(v));
  }
  return { prices: out, at: nowIso() };
}

const candleCache = new Map<string, Candle[]>();
/**
 * Quote tokens (USDC, USDT, SOL) are priced from their highest-24h-volume pool against another quote
 * token, because CoinGecko's token-level OHLCV can follow a thin pool (USDC came back as 12 candles
 * of a USDC/XLM pool). Stocks use the token-level OHLCV.
 */
const quotePriceSource = new Map<string, { pool: string; name: string } | null>();
async function quoteRefPool(mint: string) {
  if (quotePriceSource.has(mint)) return quotePriceSource.get(mint)!;
  const r: any = await call('/onchain/networks/solana/tokens/{mint}/pools', () => client.onchain.networks.tokens.pools.get(mint, { network: NETWORK, sort: 'h24_volume_usd_desc' } as any));
  const hit = (r?.data ?? []).find((p: any) => {
    const ids = [p.relationships?.base_token?.data?.id, p.relationships?.quote_token?.data?.id].map((x: string) => x?.replace(/^solana_/, ''));
    return ids.includes(mint) && ids.some((x: string) => x !== mint && QUOTES[x]);
  });
  const src = hit ? { pool: hit.attributes.address as string, name: hit.attributes.name as string } : null;
  quotePriceSource.set(mint, src);
  return src;
}

async function hourly(mint: string, sinceTs: number): Promise<Candle[]> {
  const have = candleCache.get(mint) ?? [];
  if (have.length && Math.min(...have.map((c) => c[0])) <= sinceTs) return have;
  const out: Candle[] = [...have];
  let before = have.length ? Math.min(...have.map((c) => c[0])) - 1 : undefined;
  const ref = QUOTES[mint] ? await quoteRefPool(mint) : null;
  for (let i = 0; i < OHLCV_MAX_PAGES; i++) {
    const r: any = ref
      ? await call('/onchain/networks/solana/pools/{pool}/ohlcv/hour', () =>
          client.onchain.networks.pools.ohlcv.getTimeframe('hour', { network: NETWORK, pool_address: ref.pool, token: mint, currency: 'usd', aggregate: '1', limit: 1000, ...(before ? { before_timestamp: before } : {}) } as any),
        )
      : await call('/onchain/networks/solana/tokens/{mint}/ohlcv/hour', () =>
          client.onchain.networks.tokens.ohlcv.getTimeframe('hour', { network: NETWORK, token_address: mint, aggregate: 1, limit: 1000, ...(before ? { before_timestamp: before } : {}) } as any),
        );
    const list = (r?.data?.attributes?.ohlcv_list ?? []) as Candle[];
    if (!list.length) break;
    out.push(...list);
    const oldest = Math.min(...list.map((c) => c[0]));
    if (oldest <= sinceTs) break;
    before = oldest - 1;
  }
  candleCache.set(mint, out);
  return out;
}

// ---------------- RPC helpers ----------------
const txCache = new Map<string, Promise<RpcTxLite | null>>();
function getTx(sig: string): Promise<RpcTxLite | null> {
  if (!txCache.has(sig)) txCache.set(sig, fetchTx(sig));
  return txCache.get(sig)!;
}
/** Same, but guarantees account keys (older cache entries lack them and are refetched once). */
async function getTxWithKeys(sig: string): Promise<RpcTxLite | null> {
  const t = await getTx(sig);
  if (!t || t.keys) return t;
  const fresh = fetchTxRpc(sig).then((lite) => {
    if (lite) writeFileSync(`${TX_CACHE}/${sig}.json`, JSON.stringify(lite));
    return lite;
  });
  txCache.set(sig, fresh);
  return fresh;
}
// Transfers come in fixed 30-day windows (lib/engine/windows.ts). A settled past window never changes,
// so it is cached for good; the current window is reused for OPEN_WINDOW_HOURS (a same-day rerun),
// then fetched again. Daily runs therefore fetch about one window per token instead of all of them.
// Only successful responses are cached, and only the fields used below.
const TRANSFER_CACHE = '.cache/cg-transfers-v2';
const OPEN_WINDOW_HOURS = 6;
const transferStats = { cached: 0, fetched: 0 };
async function transfersCached(owner: string, token: string, w: TimeWindow, page: number, fetchIt: () => Promise<any>): Promise<any> {
  const file = `${TRANSFER_CACHE}/${owner}_${token}_${w.id}_${page}.json`;
  if (existsSync(file)) {
    const c = JSON.parse(readFileSync(file, 'utf8'));
    if (c.final || Date.now() - c.at < OPEN_WINDOW_HOURS * 3600_000) {
      transferStats.cached++;
      return c.body;
    }
  }
  const body = await fetchIt();
  transferStats.fetched++;
  if (body) {
    const slim = {
      data: (body.data ?? []).map((r: any) => ({ attributes: { tx_hash: r.attributes.tx_hash, from_address: r.attributes.from_address, to_address: r.attributes.to_address, block_timestamp: r.attributes.block_timestamp } })),
      meta: { next_cursor: body.meta?.next_cursor ?? null },
    };
    mkdirSync(TRANSFER_CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify({ at: Date.now(), final: w.final, body: slim }));
    return slim;
  }
  return body;
}

// Confirmed transactions never change, so they are cached on disk between runs (git-ignored).
const TX_CACHE = '.cache/clmm-tx';
async function fetchTx(sig: string): Promise<RpcTxLite | null> {
  const file = `${TX_CACHE}/${sig}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as RpcTxLite | null;
  const lite = await fetchTxRpc(sig);
  if (lite) {
    mkdirSync(TX_CACHE, { recursive: true });
    writeFileSync(file, JSON.stringify(lite));
  }
  return lite;
}
async function fetchTxRpc(sig: string): Promise<RpcTxLite | null> {
  const t: any = await rpc('getTransaction', [sig, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
  const lite: RpcTxLite | null =
    t && !t.meta?.err
      ? {
          signature: sig,
          blockTime: t.blockTime,
          logs: t.meta.logMessages ?? [],
          keys: [...(t.transaction?.message?.accountKeys ?? []), ...(t.meta.loadedAddresses?.writable ?? []), ...(t.meta.loadedAddresses?.readonly ?? [])],
          pre: (t.meta.preTokenBalances ?? []).map((b: any) => ({ mint: b.mint, owner: b.owner, uiTokenAmount: { amount: b.uiTokenAmount.amount, decimals: b.uiTokenAmount.decimals } })),
          post: (t.meta.postTokenBalances ?? []).map((b: any) => ({ mint: b.mint, owner: b.owner, uiTokenAmount: { amount: b.uiTokenAmount.amount, decimals: b.uiTokenAmount.decimals } })),
        }
      : null;
  return lite;
}

async function nftOwner(mint: string): Promise<string | null> {
  for (const [program, extra] of [[TOKEN_2022, []], [SPL_TOKEN, [{ dataSize: 165 }]]] as const) {
    const r = await rpc<any[]>('getProgramAccounts', [program, { encoding: 'jsonParsed', filters: [...extra, { memcmp: { offset: 0, bytes: mint } }] }]);
    const holder = (r ?? []).map((a) => a.account?.data?.parsed?.info).find((i) => i?.tokenAmount?.amount === '1');
    if (holder?.owner) return holder.owner as string;
  }
  return null;
}

async function poolState(venue: ClmmVenue, address: string): Promise<ClmmPoolState | null> {
  const a = await rpc<any>('getAccountInfo', [address, { encoding: 'base64' }]);
  if (!a?.value) return null;
  const st = venue === 'raydium-clmm' ? decodeRaydiumPool(bytes(a.value.data[0])) : decodeOrcaPool(bytes(a.value.data[0]));
  if (st.decimals0 === null || st.decimals1 === null) {
    const m = await rpc<any>('getMultipleAccounts', [[st.mint0, st.mint1], { encoding: 'jsonParsed' }]);
    st.decimals0 = m?.value?.[0]?.data?.parsed?.info?.decimals ?? null;
    st.decimals1 = m?.value?.[1]?.data?.parsed?.info?.decimals ?? null;
  }
  return st;
}

// ---------------- 4/5. history ----------------
interface Pos {
  pick: PoolPick;
  st: ClmmPoolState;
  key: string; // flows positionKey: Raydium NFT mint, Orca position account
  account: string | null; // position account (null for closed positions found via transfers)
  nft: string | null;
  owner: string;
  state: ClmmPositionState | null; // on-chain state if open
  flows: Array<TxFlow & { ts: number; tx: string }>;
  truncated: boolean;
  foundVia: ClmmPositionDetail['found_via'];
}

function keepFlows(pos: Pos, tx: RpcTxLite) {
  const f = parseClmmTx(pos.pick.venue, tx, { pool: pos.pick.address, mint0: pos.st.mint0, mint1: pos.st.mint1, owner: pos.owner, positionHint: pos.pick.venue === 'orca' ? pos.key : null });
  for (const x of f) if (x.positionKey === pos.key) pos.flows.push({ ...x, ts: tx.blockTime, tx: tx.signature });
}

// ---------------- main ----------------
async function main() {
  const t0 = Date.now();
  const snap = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
  log('[1] pools');
  const { picks, coverage } = await pickPools(snap.stocks);
  for (const p of picks) log(`  ${p.venue.padEnd(12)} ${p.ticker.padEnd(5)} ${p.name.padEnd(18)} $${Math.round(p.reserve).toLocaleString()}`);
  log(`  ${picks.length} pools; coverage ${JSON.stringify(Object.fromEntries(Object.entries(coverage.by_venue).map(([k, v]) => [k, Math.round(v.reserve_usd)])))}`);
  if (DRY) return;

  const mintsNow = [...new Set(picks.flatMap((p) => [p.stockMint, p.quoteMint]))];
  const now = await pricesNow(mintsNow);
  const nowSrc = '/onchain/simple/networks/solana/token_price/{addresses}';

  log('\n[2-4] positions, owners, histories');
  const positions: Pos[] = [];
  const poolMeta = new Map<string, { st: ClmmPoolState; total: number; openValue: number | null; checkedValue: number | null; stockIsToken0: boolean }>();
  for (const pick of picks) {
    const st = await poolState(pick.venue, pick.address);
    if (!st || st.decimals0 === null || st.decimals1 === null) {
      errors.push({ endpoint: `rpc getAccountInfo ${pick.venue} pool`, status: 'decode', message: `${pick.address}: pool state or decimals unavailable` });
      continue;
    }
    const stockIsToken0 = st.mint0 === pick.stockMint;
    if (!stockIsToken0 && st.mint1 !== pick.stockMint) {
      errors.push({ endpoint: 'pool mints', status: 'mismatch', message: `${pick.address}: stock mint not in pool` });
      continue;
    }
    const [size, off] = pick.venue === 'raydium-clmm' ? [RAYDIUM_POSITION_SIZE, RAYDIUM_POSITION_POOL_OFFSET] : [ORCA_POSITION_SIZE, ORCA_POSITION_POOL_OFFSET];
    const accts = await rpc<any[]>('getProgramAccounts', [PROGRAM[pick.venue], { encoding: 'base64', filters: [{ dataSize: size }, { memcmp: { offset: off, bytes: pick.address } }] }]);
    if (!accts) continue;
    const p0 = now.prices.get(st.mint0) ?? null;
    const p1 = now.prices.get(st.mint1) ?? null;
    const decoded = accts
      .map((a) => ({ account: a.pubkey as string, s: pick.venue === 'raydium-clmm' ? decodeRaydiumPosition(bytes(a.account.data[0])) : decodeOrcaPosition(bytes(a.account.data[0])) }))
      .filter((x) => x.s.liquidity > 0n)
      .map((x) => {
        const amt = amountsForLiquidity(x.s.liquidity, st.sqrtPriceX64, x.s.tickLower, x.s.tickUpper);
        const value = p0 === null || p1 === null ? null : human(amt.amount0, st.decimals0!) * p0 + human(amt.amount1, st.decimals1!) * p1;
        return { ...x, value };
      })
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const chosen = decoded.slice(0, MAX_POSITIONS_PER_POOL);
    const sumV = (xs: typeof decoded) => (xs.some((x) => x.value === null) ? null : xs.reduce((a, x) => a + x.value!, 0));
    poolMeta.set(pick.address, { st, total: decoded.length, openValue: sumV(decoded), checkedValue: sumV(chosen), stockIsToken0 });
    const got = await pmap(chosen, RPC_WORKERS, async (c): Promise<Pos | null> => {
      const owner = await nftOwner(c.s.nftMint);
      if (!owner) return null;
      const pos: Pos = { pick, st, key: pick.venue === 'raydium-clmm' ? c.s.nftMint : c.account, account: c.account, nft: c.s.nftMint, owner, state: c.s, flows: [], truncated: false, foundVia: 'open position account (RPC getProgramAccounts)' };
      const sigs = (await rpc<any[]>('getSignaturesForAddress', [c.account, { limit: MAX_SIGS }])) ?? [];
      pos.truncated = sigs.length >= MAX_SIGS;
      for (const s of sigs) {
        if (s.err) continue;
        const tx = await getTx(s.signature);
        if (tx) keepFlows(pos, tx);
      }
      return pos;
    });
    for (const g of got) if (g) positions.push(g);
    log(`  ${pick.venue} ${pick.ticker} ${pick.name} ${pick.address.slice(0, 6)}…: ${decoded.length} open (liq>0), read ${chosen.length}; positions so far ${positions.length}; rpc ${calls.rpc}`);
  }

  log('\n[5] closed positions via CoinGecko transfers');
  const poolByAddr = new Map(picks.map((p) => [p.address, p]));
  const knownKeys = new Set(positions.map((p) => p.key));
  const owners = [...new Set(positions.map((p) => p.owner))];
  const nowTs = Math.floor(Date.now() / 1000);
  let unattributed = 0;
  let ownersDone = 0;
  await pmap(owners, 8, async (owner) => { // CoinGecko gate keeps calls ≤ 4/s; parallel owners hide latency
    const myPools = [...new Set(positions.filter((p) => p.owner === owner).map((p) => p.pick.address))].map((a) => poolByAddr.get(a)!);
    const tokens = [...new Set(myPools.flatMap((p) => [p.stockMint, p.quoteMint]))];
    const txPools = new Map<string, Set<string>>();
    for (const token of tokens)
      for (const w of transferWindows(nowTs, LOOKBACK_DAYS)) {
        let cursor: string | undefined;
        for (let page = 0; page < MAX_TRANSFER_PAGES; page++) {
          const r: any = await transfersCached(owner, token, w, page, () =>
            call('/onchain/networks/solana/wallets/{address}/transfers', () =>
              client.onchain.networks.wallets.transfers.get(owner, { network: NETWORK, token, from: String(w.from), to: String(w.to), per_page: 100, ...(cursor ? { cursor } : {}) } as any),
            ),
          );
          for (const row of r?.data ?? []) {
            const a = row.attributes;
            // Aligned windows reach a little past the lookback; keep the search exactly LOOKBACK_DAYS long.
            if (Date.parse(a.block_timestamp) / 1000 < nowTs - LOOKBACK_DAYS * 86400) continue;
            const pool = poolByAddr.has(a.from_address) ? a.from_address : poolByAddr.has(a.to_address) ? a.to_address : null;
            if (pool) (txPools.get(a.tx_hash) ?? txPools.set(a.tx_hash, new Set()).get(a.tx_hash)!).add(pool);
          }
          cursor = r?.meta?.next_cursor || undefined;
          if (!cursor) break;
        }
      }
    const found = new Map<string, Pos>();
    const sigList = [...txPools].slice(0, MAX_CLOSED_TX_PER_OWNER);
    const txs = await pmap(sigList, 2, ([sig]) => getTx(sig));
    // Pass 1: this owner's positions per pool, from events that name them (and the open positions read in 2-4).
    const candidates = new Map<string, Set<string>>();
    for (const p of positions) if (p.owner === owner) (candidates.get(p.pick.address) ?? candidates.set(p.pick.address, new Set()).get(p.pick.address)!).add(p.key);
    for (const [k, [, pools]] of sigList.entries())
      for (const addr of pools) {
        const meta = poolMeta.get(addr);
        if (!txs[k] || !meta) continue;
        for (const f of parseClmmTx(poolByAddr.get(addr)!.venue, txs[k]!, { pool: addr, mint0: meta.st.mint0, mint1: meta.st.mint1, owner }))
          if (f.positionKey) (candidates.get(addr) ?? candidates.set(addr, new Set()).get(addr)!).add(f.positionKey);
      }
    // Pass 2: Orca fee claims with no event need the tx's account keys to find their position.
    for (const [k, [sig, pools]] of sigList.entries()) {
      const t = txs[k];
      if (t && !t.keys && [...pools].some((a) => poolByAddr.get(a)!.venue === 'orca') && t.logs.some((l) => /Instruction: CollectFees(V2)?$/.test(l))) txs[k] = await getTxWithKeys(sig);
    }
    for (const [k, [sig, pools]] of sigList.entries()) {
      const tx = txs[k];
      if (!tx) continue;
      for (const addr of pools) {
        const pick = poolByAddr.get(addr)!;
        const meta = poolMeta.get(addr);
        if (!meta) continue;
        for (const f of parseClmmTx(pick.venue, tx, { pool: addr, mint0: meta.st.mint0, mint1: meta.st.mint1, owner, candidates: candidates.get(addr) })) {
          if (!f.positionKey) {
            unattributed++;
            continue;
          }
          if (knownKeys.has(f.positionKey)) continue;
          const p = found.get(f.positionKey) ?? { pick, st: meta.st, key: f.positionKey, account: pick.venue === 'orca' ? f.positionKey : null, nft: pick.venue === 'raydium-clmm' ? f.positionKey : null, owner, state: null, flows: [], truncated: false, foundVia: 'owner transfers (CoinGecko /wallets/{address}/transfers)' as const };
          p.flows.push({ ...f, ts: tx.blockTime, tx: sig });
          found.set(f.positionKey, p);
        }
      }
    }
    for (const p of found.values()) {
      // Still-open positions outside the read set are skipped; only fully closed ones are added.
      if (netLiquidity(p.flows.filter((x) => x.kind !== 'fees')) > 0n) continue;
      if (!p.flows.some((x) => x.kind === 'decrease')) continue;
      positions.push(p);
      knownKeys.add(p.key);
    }
    ownersDone++;
    if (ownersDone % 20 === 0 || ownersDone === owners.length) log(`  owners ${ownersDone}/${owners.length}; positions ${positions.length}; cg ${calls.coingecko}; rpc ${calls.rpc}; transfer pages cached ${transferStats.cached}, fetched ${transferStats.fetched}`);
  });

  log('\n[6] pricing');
  const minTs = new Map<string, number>();
  for (const p of positions)
    for (const f of p.flows) for (const m of [p.st.mint0, p.st.mint1]) minTs.set(m, Math.min(minTs.get(m) ?? Infinity, f.ts));
  const histAt = nowIso();
  for (const [m, ts] of minTs) await hourly(m, ts);
  for (const [m, r] of quotePriceSource) log(`  ${QUOTES[m]} priced from ${r ? `${r.name} (${r.pool})` : 'token OHLCV'}`);

  const at = nowIso();
  const details: Record<string, ClmmPositionDetail> = {};
  const sources: Record<ClmmVenue, Record<string, LpPoolRecord[]>> = { 'raydium-clmm': {}, orca: {} };
  const poolEntries = new Map<string, LpPositionEntry[]>();
  for (const p of positions) {
    const meta = poolMeta.get(p.pick.address)!;
    const { st, stockIsToken0 } = meta;
    const d0 = st.decimals0!;
    const d1 = st.decimals1!;
    const c0 = candleCache.get(st.mint0) ?? [];
    const c1 = candleCache.get(st.mint1) ?? [];
    const flows = [...p.flows].sort((a, b) => a.ts - b.ts || (a.kind === 'open' ? -1 : 1));
    const priced: PricedFlow[] = flows.map((f) => {
      const a0 = human(f.amount0, d0);
      const a1 = human(f.amount1, d1);
      const q0 = a0 > 0 ? priceAt(c0, f.ts, PRICE_MAX_GAP_SEC)?.price ?? null : 0;
      const q1 = a1 > 0 ? priceAt(c1, f.ts, PRICE_MAX_GAP_SEC)?.price ?? null : 0;
      return { ts: f.ts, tx: f.tx, kind: f.kind, amount0: a0, amount1: a1, usd: q0 === null || q1 === null ? null : a0 * q0 + a1 * q1 };
    });
    const cur = p.state ? amountsForLiquidity(p.state.liquidity, st.sqrtPriceX64, p.state.tickLower, p.state.tickUpper) : { amount0: 0, amount1: 0 };
    const current = { amount0: human(cur.amount0, d0), amount1: human(cur.amount1, d1) };
    const hasOpen = flows.some((f) => f.kind === 'open');
    const net = netLiquidity(flows.filter((f) => f.kind !== 'fees'));
    const onchain = p.state?.liquidity ?? 0n;
    const complete = hasOpen && !p.truncated && net === onchain;
    const note = complete
      ? `Opening deposit found; Σ liquidity changes = ${p.state ? 'on-chain liquidity' : '0 (closed)'}.`
      : !hasOpen
        ? p.state
          ? 'Opening transaction not found in the position history.'
          : `Opened before the ${LOOKBACK_DAYS}-day transfer window.`
        : p.truncated
          ? `More than ${MAX_SIGS} transactions; history truncated.`
          : `Σ liquidity changes (${net}) ≠ on-chain liquidity (${onchain}): a transaction was missed.`;
    let result = clmmPositionPnl(priced, current, { p0: now.prices.get(st.mint0) ?? null, p1: now.prices.get(st.mint1) ?? null }, complete);
    if (flows.some((f) => f.mixed) && result.pnlUsd !== null) result = { ...result, pnlUsd: null, pnlPct: null, naReason: 'a fee claim shared its transaction with a swap through the same pool, so the fee cannot be separated' };

    const range = p.state ? stockQuotePrices(p.state.tickLower, p.state.tickUpper, st.sqrtPriceX64, d0, d1, stockIsToken0) : null;
    const firstOpen = flows.find((f) => f.kind === 'open' && f.tickLower !== null);
    const closedRange = !range && firstOpen ? stockQuotePrices(firstOpen.tickLower!, firstOpen.tickUpper!, st.sqrtPriceX64, d0, d1, stockIsToken0) : null;
    const r = range ?? closedRange;
    const ref = now.prices.get(p.pick.stockMint) ?? null;
    const usd = r ? rangeToUsd(r.min, r.max, r.current, ref) : null;
    const swap = (a0: number, a1: number) => (stockIsToken0 ? { stock: a0, quote: a1 } : { stock: a1, quote: a0 });
    const id = `${p.pick.venue}:${p.key}`;
    const src = p.pick.venue === 'raydium-clmm' ? 'Solana RPC: Raydium CLMM events (getSignaturesForAddress + getTransaction); USD: CoinGecko /tokens/{stock}/ohlcv/hour + /pools/{quote ref pool}/ohlcv/hour' : 'Solana RPC: Orca Whirlpool events + vault deltas for fee claims; USD: CoinGecko /tokens/{stock}/ohlcv/hour + /pools/{quote ref pool}/ohlcv/hour';
    details[id] = {
      id,
      venue: p.pick.venue,
      pool: p.pick.address,
      pool_name: p.pick.name,
      ticker: p.pick.ticker,
      stock_mint: p.pick.stockMint,
      stock_symbol: p.pick.stockSymbol,
      quote_symbol: p.pick.quoteSymbol,
      owner: p.owner,
      position: p.key,
      status: p.state ? 'open' : 'closed',
      min_price: r?.min ?? null,
      max_price: r?.max ?? null,
      min_price_usd: usd?.min ?? null,
      max_price_usd: usd?.max ?? null,
      current: swap(current.amount0, current.amount1),
      flows: priced.map((f, i): ClmmFlowEntry => ({ ts: f.ts, tx: f.tx, kind: f.kind, ...swap(f.amount0, f.amount1), usd: f.usd, ...(flows[i].mixed ? { mixed: true } : {}) })),
      complete,
      completeness_note: note,
      result,
      found_via: p.foundVia,
      source_endpoint: src,
      fetched_at: at,
    };

    if (result.pnlUsd !== null) {
      const lp: LpPosition = {
        isClosed: !p.state,
        createdAt: flows[0]?.ts ?? 0,
        closedAt: p.state ? null : (flows.at(-1)?.ts ?? null),
        depositsUsd: result.depositsUsd ?? 0,
        withdrawalsUsd: result.withdrawalsUsd ?? 0,
        feesUsd: result.feesUsd ?? 0,
        pnlUsd: result.pnlUsd,
      };
      const list = (sources[p.pick.venue][p.owner] ??= []);
      let rec = list.find((x) => x.pool === p.pick.address);
      if (!rec) list.push((rec = { venue: p.pick.venue, pool: p.pick.address, name: p.pick.name, ticker: p.pick.ticker, positions: [], source_endpoint: src, fetched_at: at }));
      rec.positions.push(lp);
    }

    if (p.state && r) {
      const e: LpPositionEntry = {
        owner: p.owner,
        pool: p.pick.address,
        position: p.key,
        min_price: r.min,
        max_price: r.max,
        pool_active_price: r.current,
        quote_symbol: p.pick.quoteSymbol,
        min_price_usd: usd?.min ?? null,
        max_price_usd: usd?.max ?? null,
        is_out_of_range: r.current < r.min || r.current > r.max,
        stance: rangeStance(r.min, r.max, r.current),
        pnl_usd: result.pnlUsd,
        pnl_pct: result.pnlPct,
        created_at: flows[0]?.ts ?? null,
        owner_status: snap.wallets[p.owner]?.status ?? null,
        venue: p.pick.venue,
        value_usd: result.valueUsd,
        detail_id: id,
      };
      (poolEntries.get(p.pick.address) ?? poolEntries.set(p.pick.address, []).get(p.pick.address)!).push(e);
    }
  }

  // ---------------- write ----------------
  for (const s of snap.stocks) {
    s.lp = s.lp.filter((x) => !(VENUES as string[]).includes(x.venue ?? 'meteora'));
    for (const pick of picks.filter((p) => p.ticker === s.ticker)) {
      const meta = poolMeta.get(pick.address);
      if (!meta) continue;
      const ps = poolEntries.get(pick.address) ?? [];
      const refW = s.wrappers.find((w) => w.mint === pick.stockMint);
      const entry: LpPoolEntry = {
        address: pick.address,
        name: pick.name,
        mint: pick.stockMint,
        reserve_usd: { value: pick.reserve, source_endpoint: '/onchain/networks/solana/tokens/{mint}/pools', fetched_at: pick.at },
        reference_price: now.prices.has(pick.stockMint)
          ? { value: now.prices.get(pick.stockMint)!, source_endpoint: nowSrc, fetched_at: now.at }
          : { value: refW?.price_usd.value ?? null, source_endpoint: refW?.price_usd.source_endpoint ?? nowSrc, fetched_at: refW?.price_usd.fetched_at ?? now.at, ...(refW?.price_usd.value == null ? { na_reason: 'no CoinGecko price for the stock token' } : {}) },
        positions: ps,
        owners_total: new Set(ps.map((x) => x.owner)).size,
        owners_checked: new Set(ps.map((x) => x.owner)).size,
        summary: lpStanceSummary(ps.map((x) => ({ owner: x.owner, minPrice: x.min_price, maxPrice: x.max_price })), ps[0]?.pool_active_price ?? 0),
        quote_symbol: pick.quoteSymbol,
        fetched_at: at,
        venue: pick.venue,
        positions_total: meta.total,
        positions_checked: Math.min(meta.total, MAX_POSITIONS_PER_POOL),
        open_value_usd: meta.openValue,
        checked_value_usd: meta.checkedValue,
      };
      s.lp.push(entry);
    }
  }
  for (const w of Object.values(snap.wallets)) w.lp_positions = (w.lp_positions ?? []).filter((x) => !(VENUES as string[]).includes(x.venue ?? 'meteora'));
  for (const ps of poolEntries.values()) for (const x of ps) snap.wallets[x.owner]?.lp_positions.push(x);

  const detail = readLpDetail(snap);
  detail.clmm_positions = { ...Object.fromEntries(Object.entries(detail.clmm_positions).filter(([, d]) => !(VENUES as string[]).includes(d.venue))), ...details };
  detail.lp_sources = { ...detail.lp_sources, ...Object.fromEntries(VENUES.map((v) => [v, sources[v]])) };
  snap.lp_coverage = coverage;
  if (detail.lp_sources.meteora) snap.lp_wallets = rebuildLpWallets(detail.lp_sources, (o) => snap.wallets[o]?.status ?? null, nowTs);
  else log('  WARNING: lp_sources.meteora missing. Run npm run snapshot:lp to merge Meteora LPs; lp_wallets left unchanged.');
  const meta = snap.lp_wallets_meta ?? { generated_at: at, pools: 0, owners: 0, meteora_calls: 0, rpc_calls: 0, errors: 0 };
  meta.venues = { ...(meta.venues ?? {}) };
  for (const v of VENUES) {
    const ds = Object.values(details).filter((d) => d.venue === v);
    meta.venues[v] = {
      generated_at: at,
      pools: picks.filter((p) => p.venue === v && poolMeta.has(p.address)).length,
      owners: new Set(ds.map((d) => d.owner)).size,
      positions: ds.length,
      closed_found: ds.filter((d) => d.status === 'closed').length,
      complete: ds.filter((d) => d.complete).length,
      calls: { coingecko: calls.coingecko, rpc: calls.rpc },
      errors: errors.length,
    };
  }
  snap.lp_wallets_meta = meta;
  // Call counts stay per venue in lp_wallets_meta.venues (snap.calls describes the main snapshot run).
  snap.errors = [...snap.errors.filter((x) => !x.endpoint.startsWith('clmm-lp ')), ...errors.map((x) => ({ ...x, endpoint: `clmm-lp ${x.endpoint}` }))];
  snap.notes = [...snap.notes.filter((n) => !n.startsWith('clmm-lp:')), `clmm-lp: ${VENUES.join(' + ')} positions and histories added ${at} (${unattributed} unattributed fee flows skipped; prices from ${histAt}; quote prices from ${[...quotePriceSource].map(([m, r]) => `${QUOTES[m]}: ${r ? `${r.name} ${r.pool}` : 'token OHLCV'}`).join(', ')})`];
  const totalCalls = calls.coingecko + calls.rpc;
  const MAX_ERROR_SHARE = 0.03;
  if (errors.length > MAX_ERROR_SHARE * totalCalls) {
    const top = Object.entries(errors.reduce<Record<string, number>>((a, e) => ((a[`${e.endpoint} ${e.status}`] = (a[`${e.endpoint} ${e.status}`] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]).slice(0, 5);
    console.error(`${errors.length} errors in ${totalCalls} calls (> ${MAX_ERROR_SHARE * 100}%): ${JSON.stringify(top)}. Stopping, snapshot not written; rerun (cached transactions are reused).`);
    process.exit(1);
  }
  writeLpDetail(detail, snap);
  writeFileSync(PATH, JSON.stringify(snap));

  const ds = Object.values(details);
  log(`\ndone in ${Math.round((Date.now() - t0) / 1000)}s: ${ds.length} positions (${ds.filter((d) => d.status === 'closed').length} closed, ${ds.filter((d) => d.complete).length} complete, ${ds.filter((d) => d.result.pnlUsd !== null).length} with PnL); calls ${JSON.stringify(calls)}; errors ${errors.length}`);
  for (const v of VENUES) log(`  ${POOL_LINK[v]}: ${JSON.stringify(meta.venues[v])}`);
}

main();
