/**
 * Validates the method used for Raydium/Orca LP history against Meteora, which publishes its own
 * per-position accounting. For a sample of Meteora LPs with closed positions in the last 120 days:
 *   - discovery: does CoinGecko /wallets/{owner}/transfers (pool as counterparty, LP-shaped tx)
 *     find a deposit at each position's open and a withdrawal at its close?
 *   - amounts: for positions that don't overlap another of the owner's positions in the pool,
 *     do the transferred token amounts match Meteora's allTimeDeposits / allTimeWithdrawals+Fees?
 *   - valuation: does amount × CoinGecko hourly price match Meteora's USD figures?
 * Writes snapshot.lp_method_check.  npm run validate:lp
 */
import { config as loadEnv } from 'dotenv';
import { readFileSync, writeFileSync } from 'node:fs';
import { cg, describeCgError } from '../lib/coingecko';
import { priceAt } from '../lib/engine/followCost';
import { lpTxFlows, median, relDiff, type PoolTransfer } from '../lib/engine/lpCheck';
import type { Candle } from '../lib/types';
import type { Snapshot } from '../lib/snapshot-types';

loadEnv({ path: '.env.local' });
const PATH = 'data/snapshot/latest.json';
const METEORA = 'https://dlmm.datapi.meteora.ag';
const SAMPLE_PAIRS = Number(process.argv.find((a) => a.startsWith('--pairs='))?.split('=')[1] ?? 15);
const LOOKBACK_DAYS = 120;
const MATCH_SEC = 90;

const client = cg();
const calls = { coingecko: 0, meteora: 0 };
const errors: Snapshot['errors'] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCg = 0;
async function call<T>(endpoint: string, fn: () => Promise<T>): Promise<T | null> {
  const w = lastCg + 250 - Date.now();
  if (w > 0) await sleep(w);
  lastCg = Date.now();
  calls.coingecko++;
  try {
    return await fn();
  } catch (err) {
    errors.push({ endpoint, ...describeCgError(err) });
    return null;
  }
}
async function meteora<T = any>(path: string): Promise<T | null> {
  await sleep(150);
  calls.meteora++;
  const r = await fetch(`${METEORA}${path}`, { headers: { accept: 'application/json', 'user-agent': 'smartwallet-ustokenized/0.1' } }).catch(() => null);
  if (!r?.ok) {
    errors.push({ endpoint: `meteora ${path.split('?')[0]}`, status: r?.status ?? 'error', message: r?.statusText ?? 'fetch failed' });
    return null;
  }
  return (await r.json()) as T;
}

// Same pricing as snapshot:clmm: quote tokens from their highest-volume pool against another quote token
// (token-level OHLCV for USDC follows a thin pool), stocks from token-level OHLCV.
const QUOTES = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'So11111111111111111111111111111111111111112']);
const refPools = new Map<string, string | null>();
async function quoteRefPool(mint: string): Promise<string | null> {
  if (refPools.has(mint)) return refPools.get(mint)!;
  const r: any = await call('/onchain/networks/solana/tokens/{mint}/pools', () => client.onchain.networks.tokens.pools.get(mint, { network: 'solana', sort: 'h24_volume_usd_desc' } as any));
  const hit = (r?.data ?? []).find((p: any) => {
    const ids = [p.relationships?.base_token?.data?.id, p.relationships?.quote_token?.data?.id].map((x: string) => x?.replace(/^solana_/, ''));
    return ids.includes(mint) && ids.some((x: string) => x !== mint && QUOTES.has(x));
  });
  const pool = hit ? (hit.attributes.address as string) : null;
  refPools.set(mint, pool);
  return pool;
}

const candles = new Map<string, Candle[]>();
async function hourly(mint: string, since: number) {
  const have = candles.get(mint);
  if (have && Math.min(...have.map((c) => c[0])) <= since) return have;
  const out: Candle[] = [];
  let before: number | undefined;
  const ref = QUOTES.has(mint) ? await quoteRefPool(mint) : null;
  for (let i = 0; i < 4; i++) {
    const r: any = ref
      ? await call('/onchain/networks/solana/pools/{pool}/ohlcv/hour', () =>
          client.onchain.networks.pools.ohlcv.getTimeframe('hour', { network: 'solana', pool_address: ref, token: mint, currency: 'usd', aggregate: '1', limit: 1000, ...(before ? { before_timestamp: before } : {}) } as any),
        )
      : await call('/onchain/networks/solana/tokens/{mint}/ohlcv/hour', () =>
          client.onchain.networks.tokens.ohlcv.getTimeframe('hour', { network: 'solana', token_address: mint, aggregate: 1, limit: 1000, ...(before ? { before_timestamp: before } : {}) } as any),
        );
    const list = (r?.data?.attributes?.ohlcv_list ?? []) as Candle[];
    if (!list.length) break;
    out.push(...list);
    const oldest = Math.min(...list.map((c) => c[0]));
    if (oldest <= since) break;
    before = oldest - 1;
  }
  candles.set(mint, out);
  return out;
}

async function main() {
  const snap = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
  const now = Math.floor(Date.now() / 1000);
  const since = now - LOOKBACK_DAYS * 86400;
  const pairs = Object.values(snap.lp_wallets ?? {})
    .flatMap((w) => w.pools.filter((p) => (p.venue ?? 'meteora') === 'meteora' && p.closed > 0).map((p) => ({ owner: w.address, pool: p.pool, closed: p.closed })))
    .sort((a, b) => a.closed - b.closed) // small LPs first: fewer overlapping positions, cleaner checks
    .filter((_, i, a) => i % Math.max(1, Math.floor(a.length / SAMPLE_PAIRS)) === 0)
    .slice(0, SAMPLE_PAIRS);

  let positions = 0, openFound = 0, closeFound = 0;
  const amountDiffs: number[] = [];
  const usdDiffs: number[] = [];
  let compared = 0;
  const examples: Array<Record<string, unknown>> = [];

  for (const pr of pairs) {
    const info = await meteora<any>(`/pools/${pr.pool}`);
    if (!info) continue;
    const mx = info.token_x.address as string;
    const my = info.token_y.address as string;
    const list: any[] = [];
    for (let page = 1; page <= 3; page++) {
      const r = await meteora<any>(`/positions/${pr.pool}/pnl?user=${pr.owner}&status=all&page=${page}&page_size=100`);
      list.push(...(r?.positions ?? []));
      if (!r?.hasNext) break;
    }
    const closed = list.filter((p) => p.isClosed && Number(p.createdAt) >= since);
    if (!closed.length) continue;

    const transfers: PoolTransfer[] = [];
    for (const token of [mx, my])
      for (let end = now; end > since; end -= 30 * 86400) {
        let cursor: string | undefined;
        for (let page = 0; page < 3; page++) {
          const r: any = await call('/onchain/networks/solana/wallets/{address}/transfers', () =>
            client.onchain.networks.wallets.transfers.get(pr.owner, { network: 'solana', token, from: String(Math.max(since, end - 30 * 86400 + 1)), to: String(end), per_page: 100, ...(cursor ? { cursor } : {}) } as any),
          );
          for (const row of r?.data ?? []) {
            const a = row.attributes;
            if (a.to_address === pr.pool && a.direction === 'out') transfers.push({ tx: a.tx_hash, ts: Date.parse(a.block_timestamp) / 1000, mint: a.token_address, signed: Number(a.amount) });
            else if (a.from_address === pr.pool && a.direction === 'in') transfers.push({ tx: a.tx_hash, ts: Date.parse(a.block_timestamp) / 1000, mint: a.token_address, signed: -Number(a.amount) });
          }
          cursor = r?.meta?.next_cursor || undefined;
          if (!cursor) break;
        }
      }
    const flows = lpTxFlows(transfers);
    const cx = await hourly(mx, since);
    const cy = await hourly(my, since);
    const usd = (amts: Record<string, number>, ts: number) => {
      const px = priceAt(cx, ts, 12 * 3600)?.price ?? null;
      const py = priceAt(cy, ts, 12 * 3600)?.price ?? null;
      const ax = amts[mx] ?? 0, ay = amts[my] ?? 0;
      if ((ax && px === null) || (ay && py === null)) return null;
      return ax * (px ?? 0) + ay * (py ?? 0);
    };

    for (const p of closed) {
      positions++;
      const c0 = Number(p.createdAt), c1 = Number(p.closedAt);
      const hasOpen = flows.some((f) => f.kind === 'deposit' && Math.abs(f.ts - c0) <= MATCH_SEC);
      const hasClose = flows.some((f) => f.kind === 'withdraw' && Math.abs(f.ts - c1) <= MATCH_SEC);
      if (hasOpen) openFound++;
      if (hasClose) closeFound++;
      const overlaps = list.some((q) => q !== p && Number(q.createdAt) <= c1 + MATCH_SEC && (q.isClosed ? Number(q.closedAt) : now) >= c0 - MATCH_SEC);
      if (overlaps || !hasOpen || !hasClose) continue;
      const inWin = flows.filter((f) => f.ts >= c0 - MATCH_SEC && f.ts <= c1 + MATCH_SEC);
      const sum = (kind: 'deposit' | 'withdraw', m: string) => inWin.filter((f) => f.kind === kind).reduce((a, f) => a + (f.amounts[m] ?? 0), 0);
      const mDepX = Number(p.allTimeDeposits.tokenX.amount), mDepY = Number(p.allTimeDeposits.tokenY.amount);
      const mOutX = Number(p.allTimeWithdrawals.tokenX.amount) + Number(p.allTimeFees.tokenX.amount);
      const mOutY = Number(p.allTimeWithdrawals.tokenY.amount) + Number(p.allTimeFees.tokenY.amount);
      const ours = { depX: sum('deposit', mx), depY: sum('deposit', my), outX: sum('withdraw', mx), outY: sum('withdraw', my) };
      for (const [a, b] of [[ours.depX, mDepX], [ours.depY, mDepY], [ours.outX, mOutX], [ours.outY, mOutY]]) if (a || b) amountDiffs.push(relDiff(a, b));
      const ourDepUsd = inWin.filter((f) => f.kind === 'deposit').reduce<number | null>((a, f) => (a === null ? null : (usd(f.amounts, f.ts) ?? NaN) + a), 0);
      const mDepUsd = Number(p.allTimeDeposits.total.usd);
      if (ourDepUsd !== null && Number.isFinite(ourDepUsd) && mDepUsd > 0) usdDiffs.push(relDiff(ourDepUsd, mDepUsd));
      compared++;
      if (examples.length < 5) examples.push({ pool: info.name, meteora: { deposit_x: mDepX, deposit_y: mDepY, out_x: mOutX, out_y: mOutY, deposit_usd: mDepUsd }, ours: { deposit_x: ours.depX, deposit_y: ours.depY, out_x: ours.outX, out_y: ours.outY, deposit_usd: ourDepUsd } });
    }
    console.log(`  ${info.name} ${pr.owner.slice(0, 4)}…: ${closed.length} closed in window; running open ${openFound}/${positions}, close ${closeFound}/${positions}, compared ${compared}`);
  }

  const q = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] : null);
  const check = {
    generated_at: new Date().toISOString(),
    pairs: pairs.length,
    positions,
    open_found: openFound,
    close_found: closeFound,
    compared,
    amount_median_diff: median(amountDiffs),
    amount_p90_diff: q(amountDiffs, 0.9),
    amount_within_1pct: amountDiffs.length ? amountDiffs.filter((d) => d <= 0.01).length / amountDiffs.length : null,
    usd_median_diff: median(usdDiffs),
    usd_p90_diff: q(usdDiffs, 0.9),
    examples,
    calls,
    errors: errors.length,
    source_endpoint: 'Meteora /positions/{pool}/pnl?status=all vs CoinGecko /onchain/networks/solana/wallets/{address}/transfers + /tokens/{stock}/ohlcv/hour + /pools/{quote ref pool}/ohlcv/hour',
  };
  if (!positions || errors.length > 0.1 * (calls.coingecko + calls.meteora)) {
    console.error(`Check incomplete (${positions} positions, ${errors.length} errors in ${calls.coingecko + calls.meteora} calls). Not written.`);
    process.exit(1);
  }
  // Re-read right before writing so a snapshot rebuilt meanwhile is not overwritten with stale data.
  const fresh = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
  fresh.lp_method_check = check;
  writeFileSync(PATH, JSON.stringify(fresh));
  console.log(JSON.stringify(check, null, 1));
}

main();
