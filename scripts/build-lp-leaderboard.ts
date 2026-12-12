/**
 * Proven-LP leaderboard. For every Meteora DLMM pool already in the snapshot (stock as base,
 * USDC/USDT/SOL as quote, >= $10k liquidity):
 *   1. Solana RPC getProgramAccounts -> every wallet that currently owns a position there
 *   2. Meteora /positions/{pool}/pnl?user=&status=all -> each owner's open AND closed positions
 *   3. scoreLp() per owner across pools
 * Writes snapshot.lp_wallets into data/snapshot/latest.json. No CoinGecko calls.
 *   npm run snapshot:lp
 */
import { config as loadEnv } from 'dotenv';
import { redactRpc, rpcEndpoint } from '../lib/rpcEndpoint';
import { readFileSync, writeFileSync } from 'node:fs';
import type { LpPosition } from '../lib/engine/lpScore';
import { rebuildLpWallets } from '../lib/engine/lpMerge';
import { readLpDetail, writeLpDetail } from '../lib/lpDetailFile';
import type { LpPoolRecord, LpWalletEntry, Snapshot } from '../lib/snapshot-types';

const PATH = 'data/snapshot/latest.json';
const METEORA = 'https://dlmm.datapi.meteora.ag';
const DLMM_PROGRAM = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';
loadEnv({ path: '.env.local' });
const RPC_EP = rpcEndpoint();
const RPC = RPC_EP.url;
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ENDPOINT = 'meteora /positions/{pool}/pnl?status=all';

const calls = { meteora: 0, rpc: 0 };
const errors: Snapshot['errors'] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastMeteora = 0;
let lastRpc = 0;

async function meteora<T = any>(path: string): Promise<T | null> {
  const wait = lastMeteora + 150 - Date.now();
  if (wait > 0) await sleep(wait);
  lastMeteora = Date.now();
  calls.meteora++;
  try {
    const r = await fetch(`${METEORA}${path}`, { headers: { accept: 'application/json', 'user-agent': 'smartwallet-ustokenized/0.1' } });
    if (!r.ok) {
      errors.push({ endpoint: `meteora ${path.split('?')[0]}`, status: r.status, message: r.statusText });
      return null;
    }
    return (await r.json()) as T;
  } catch (err) {
    errors.push({ endpoint: `meteora ${path.split('?')[0]}`, status: 'error', message: String(err).slice(0, 200) });
    return null;
  }
}

async function rpc<T = any>(method: string, params: unknown[]): Promise<T | null> {
  const wait = lastRpc + 400 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRpc = Date.now();
  calls.rpc++;
  try {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const j: any = await r.json();
    if (j.error) {
      errors.push({ endpoint: `rpc ${method}`, status: j.error.code ?? 'rpc', message: redactRpc(String(j.error.message), RPC_EP).slice(0, 200) });
      return null;
    }
    return j.result as T;
  } catch (err) {
    errors.push({ endpoint: `rpc ${method}`, status: 'error', message: redactRpc(String(err), RPC_EP).slice(0, 200) });
    return null;
  }
}

function b58(bytes: Uint8Array): string {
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

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

async function main() {
  const t0 = Date.now();
  const snap = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
  const pools = snap.stocks.flatMap((s) => s.lp.filter((p) => (p.venue ?? 'meteora') === 'meteora').map((p) => ({ address: p.address, name: p.name, ticker: s.ticker })));
  const byOwner = new Map<string, { positions: LpPosition[]; pools: LpWalletEntry['pools']; records: LpPoolRecord[] }>();
  const nowTs = Math.floor(Date.now() / 1000);

  for (const p of pools) {
    const accts = await rpc<any[]>('getProgramAccounts', [DLMM_PROGRAM, { encoding: 'base64', dataSlice: { offset: 40, length: 32 }, filters: [{ memcmp: { offset: 8, bytes: p.address } }] }]);
    if (!accts) continue;
    const owners = [...new Set(accts.map((x) => b58(Buffer.from(x.account.data[0], 'base64'))))];
    for (const o of owners) {
      const ps: LpPosition[] = [];
      for (let page = 1; page <= 5; page++) {
        const r = await meteora<any>(`/positions/${p.address}/pnl?user=${o}&status=all&page=${page}&page_size=100`);
        for (const x of r?.positions ?? [])
          ps.push({
            isClosed: !!x.isClosed,
            createdAt: num(x.createdAt),
            closedAt: x.closedAt == null ? null : num(x.closedAt),
            depositsUsd: num(x.allTimeDeposits?.total?.usd),
            withdrawalsUsd: num(x.allTimeWithdrawals?.total?.usd),
            feesUsd: num(x.allTimeFees?.total?.usd),
            pnlUsd: num(x.pnlUsd),
          });
        if (!r?.hasNext) break;
      }
      if (!ps.length) continue;
      const e = byOwner.get(o) ?? { positions: [], pools: [], records: [] };
      e.positions.push(...ps);
      e.records.push({ venue: 'meteora', pool: p.address, name: p.name, ticker: p.ticker, positions: ps, source_endpoint: ENDPOINT, fetched_at: new Date().toISOString() });
      const closed = ps.filter((x) => x.isClosed);
      e.pools.push({
        pool: p.address,
        name: p.name,
        ticker: p.ticker,
        positions: ps.length,
        closed: closed.length,
        realized_pnl_usd: closed.reduce((a, x) => a + x.pnlUsd, 0),
        unrealized_pnl_usd: ps.filter((x) => !x.isClosed).reduce((a, x) => a + x.pnlUsd, 0),
        fees_usd: ps.reduce((a, x) => a + x.feesUsd, 0),
      });
      byOwner.set(o, e);
    }
    console.log(`  ${p.ticker} ${p.name} ${p.address.slice(0, 6)}…: ${owners.length} owners (meteora calls so far ${calls.meteora})`);
  }

  const at = new Date().toISOString();
  // Meteora records join the other venues' (Raydium CLMM, Orca from build-clmm-lp.ts); every LP is scored across all of them.
  const detail = readLpDetail(snap);
  detail.lp_sources = { ...detail.lp_sources, meteora: Object.fromEntries([...byOwner].map(([o, e]) => [o, e.records])) };
  const lp = rebuildLpWallets(detail.lp_sources, (o) => snap.wallets[o]?.status ?? null, nowTs);

  snap.lp_wallets = lp;
  snap.lp_wallets_meta = { ...(snap.lp_wallets_meta ?? {}), generated_at: at, pools: pools.length, owners: byOwner.size, meteora_calls: calls.meteora, rpc_calls: calls.rpc, errors: errors.length };
  snap.errors = [...snap.errors.filter((x) => !x.endpoint.startsWith('lp-leaderboard ')), ...errors.map((x) => ({ ...x, endpoint: `lp-leaderboard ${x.endpoint}` }))];
  writeLpDetail(detail, snap);
  writeFileSync(PATH, JSON.stringify(snap));

  const counts: Record<string, number> = {};
  for (const w of Object.values(lp)) counts[w.score.status] = (counts[w.score.status] ?? 0) + 1;
  console.log(`done in ${Math.round((Date.now() - t0) / 1000)}s; owners ${byOwner.size}; status ${JSON.stringify(counts)}; calls ${JSON.stringify(calls)}; errors ${errors.length}`);
}

main();
