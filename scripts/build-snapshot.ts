/**
 * Builds data/snapshot/latest.json (+ timestamped copy). Public onchain data only, no secrets.
 *
 *   npm run snapshot
 *
 * Pipeline: universe → seeds → wallet PnL → (survivors) trades/transfers/balances → score
 *           → flows → Meteora DLMM LP (Solana RPC + Meteora API) → follow-cost.
 * All maths lives in lib/engine (pure, unit-tested). This file only fetches and wires.
 */
import { config as loadEnv } from 'dotenv';
import { redactRpc, rpcEndpoint } from '../lib/rpcEndpoint';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { carryForwardLp } from '../lib/engine/lpMerge';
import { cg, describeCgError } from '../lib/coingecko';
import { FILTERS, FOLLOW, GUARD, SCORE } from '../config/filters';
import type { Candle, Sourced, StockTrade } from '../lib/types';
import type { FollowTradeEntry, LpPoolEntry, LpPositionEntry, Snapshot, StockEntry, WalletEntry, WrapperEntry } from '../lib/snapshot-types';
import { aggregateCoverage, costBasisCoverage, matchedPnl, parseTradeStats } from '../lib/engine/pnl';
import { activeSpanDays, fifoLots, medianHoldSeconds, mergeFills, normalizeTrade, profitableLotShare, tradesPerActiveDay } from '../lib/engine/trades';
import { classifyWallet } from '../lib/engine/filters';
import type { LotTuple } from '../lib/engine/evidence';
import { applyEvidence } from '../lib/walletEvidence';
import { scoreWallet } from '../lib/engine/score';
import { netFlows, type WalletTrade } from '../lib/engine/flows';
import { lpStanceSummary, rangeStance, rangeToUsd } from '../lib/engine/lp';
import { followStatsFromEntries, priceAt } from '../lib/engine/followCost';
import { candidateTicker, issuerShortName } from '../lib/engine/wrappers';

loadEnv({ path: '.env.local' });

// ---------------- knobs (calls budget) ----------------
const UNIVERSE_TOKENS = 25; // top tokens by Solana 24h volume → their underlyings
const ISSUERS = ['backpack-securities-ecosystem', 'xstocks-ecosystem', 'ondo-tokenized-assets'];
const TRADER_SORTS = ['realized_pnl_usd_desc', 'total_buy_usd_desc', 'unrealized_pnl_usd_desc'] as const;
const MAX_WALLET_PNL = 1200;
const MAX_TRADE_PAGES_PER_WINDOW = 4;
const MAX_DETAIL_WALLETS = 80; // balances + transfers
const LP_POOLS_PER_STOCK = 2;
const LP_MIN_RESERVE = 10_000;
const LP_MAX_OWNERS_PER_POOL = 40;
const NETWORK = 'solana';
const METEORA = 'https://dlmm.datapi.meteora.ag';
const DLMM_PROGRAM = 'LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo';
const RPC_EP = rpcEndpoint();
const RPC = RPC_EP.url;
const DEFAULT_FOLLOW_SIZE = 1_000;
/** Each wallet's stock trades in the follow window (FOLLOW.lookbackDays), filled in buildWallets, read by buildFollow. */
const followSource = new Map<string, StockTrade[]>();
const QUOTES: Record<string, string> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  So11111111111111111111111111111111111111112: 'SOL',
};

// ---------------- plumbing ----------------
const client = cg();
const calls = { coingecko: 0, meteora: 0, rpc: 0 };
const errors: Snapshot['errors'] = [];
const notes: string[] = [];
const nowIso = () => new Date().toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gate = (gap: number) => {
  let last = 0;
  return async () => {
    const w = last + gap - Date.now();
    if (w > 0) await sleep(w);
    last = Date.now();
  };
};
const cgGate = gate(250); // ≤240 RPM, Analyst limit 500
const meteoraGate = gate(150);
const rpcGate = gate(400);

async function call<T>(endpoint: string, fn: () => Promise<T>): Promise<{ data: T | null; at: string }> {
  await cgGate();
  calls.coingecko++;
  const at = nowIso();
  try {
    return { data: await fn(), at };
  } catch (err) {
    const e = describeCgError(err);
    errors.push({ endpoint, ...e });
    return { data: null, at };
  }
}

async function meteora<T = any>(path: string): Promise<T | null> {
  await meteoraGate();
  calls.meteora++;
  try {
    const r = await fetch(`${METEORA}${path}`, { headers: { accept: 'application/json', 'user-agent': 'tail-or-fade/0.1' } });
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
  await rpcGate();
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

const S = <T = number>(value: T | null | undefined, source_endpoint: string, fetched_at: string, na_reason?: string): Sourced<T> =>
  value === null || value === undefined || (typeof value === 'number' && !Number.isFinite(value))
    ? { value: null, source_endpoint, fetched_at, na_reason: na_reason ?? 'not returned by API' }
    : { value, source_endpoint, fetched_at };
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));
const log = (...a: unknown[]) => console.log(...a);

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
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

// ======================================================================
// 1. Universe
// ======================================================================
interface Tok { coin_id: string; symbol: string; name: string; issuer: string; mint: string }

async function buildUniverse() {
  log('\n[1] universe');
  const toks = new Map<string, Tok>(); // by mint
  for (const iss of ISSUERS) {
    const { data } = await call('/rwas/issuers/{id}', () => client.rwas.issuers.getID(iss));
    for (const t of (data as any)?.tokens ?? []) {
      const mint = t.platforms?.solana;
      if (mint) toks.set(mint, { coin_id: t.id, symbol: t.symbol, name: t.name, issuer: iss, mint });
    }
  }
  log(`  issuer tokens with Solana mint: ${toks.size}`);

  // Solana onchain market data, 50 mints per call.
  const market = new Map<string, { price: number | null; vol: number | null; reserve: number | null; at: string; topPool: string | null }>();
  const mints = [...toks.keys()];
  for (let i = 0; i < mints.length; i += 50) {
    const batch = mints.slice(i, i + 50);
    const { data, at } = await call('/onchain/networks/solana/tokens/multi/{addresses}', () =>
      client.onchain.networks.tokens.multi.getAddresses(batch.join(','), { network: NETWORK } as any),
    );
    for (const d of (data as any)?.data ?? []) {
      const a = d.attributes;
      market.set(a.address, {
        price: num(a.price_usd),
        vol: num(a.volume_usd?.h24),
        reserve: num(a.total_reserve_in_usd),
        at,
        topPool: d.relationships?.top_pools?.data?.[0]?.id?.replace(/^solana_/, '') ?? null,
      });
    }
  }
  const ranked = [...toks.values()]
    .filter((t) => (market.get(t.mint)?.vol ?? 0) > 0)
    .sort((a, b) => (market.get(b.mint)!.vol ?? 0) - (market.get(a.mint)!.vol ?? 0));
  log(`  tokens with Solana 24h volume: ${ranked.length}`);

  // Map top tokens to their underlying RWA, verified via /rwas/{id}?tokens=true.
  const { data: rwaList } = await call('/rwas/list', () => client.rwas.getList());
  const bySymbol = new Map<string, any[]>();
  for (const r of (rwaList as any[]) ?? []) bySymbol.set(r.symbol.toLowerCase(), [...(bySymbol.get(r.symbol.toLowerCase()) ?? []), r]);

  const stocks = new Map<string, StockEntry>();
  const unmapped: string[] = [];
  for (const t of ranked.slice(0, UNIVERSE_TOKENS)) {
    if ([...stocks.values()].some((s) => s.wrappers.some((w) => w.mint === t.mint))) continue;
    const cands = (bySymbol.get(candidateTicker(t.symbol, t.issuer)) ?? []).filter((r) => r.asset_type !== 'commodity');
    let matched: { rwa: any; detail: any; at: string } | null = null;
    for (const r of cands) {
      if (stocks.has(r.id)) {
        matched = { rwa: r, detail: null, at: '' };
        break;
      }
      const { data, at } = await call('/rwas/{id}?tokens&tokenized_market_data&sparkline', () =>
        client.rwas.getID(r.id, { tokens: true, tokenized_market_data: true, sparkline: true } as any),
      );
      if ((data as any)?.tokens?.some((x: any) => x.id === t.coin_id || x.platforms?.solana === t.mint)) {
        matched = { rwa: r, detail: data, at };
        break;
      }
    }
    if (!matched) {
      unmapped.push(t.symbol);
      continue;
    }
    if (stocks.has(matched.rwa.id)) continue;
    const d = matched.detail;
    const tm = d.tokenized_market_data ?? {};
    const src = `/rwas/${matched.rwa.id}?tokenized_market_data=true`;
    const wrappers: WrapperEntry[] = [];
    for (const x of d.tokens ?? []) {
      const mint = x.platforms?.solana;
      if (!mint || !ISSUERS.includes(x.issuer_details?.id)) continue;
      const m = market.get(mint);
      const at = m?.at ?? matched.at;
      wrappers.push({
        coin_id: x.id,
        symbol: x.symbol,
        name: x.name,
        issuer: x.issuer_details.id,
        issuer_name: issuerShortName(x.issuer_details.id),
        mint,
        price_usd: S(m?.price, '/onchain/networks/solana/tokens/multi', at, m ? undefined : 'token not tracked onchain'),
        volume24h_solana_usd: S(m?.vol, '/onchain/networks/solana/tokens/multi', at, m ? undefined : 'token not tracked onchain'),
        reserve_usd: S(m?.reserve, '/onchain/networks/solana/tokens/multi', at, m ? undefined : 'token not tracked onchain'),
        top_pool: null,
      });
    }
    const solVol = wrappers.reduce((s, w) => s + (w.volume24h_solana_usd.value ?? 0), 0);
    stocks.set(matched.rwa.id, {
      rwa_id: matched.rwa.id,
      ticker: matched.rwa.symbol.toUpperCase(),
      name: d.name ?? matched.rwa.name,
      asset_type: matched.rwa.asset_type,
      tokenized_market: {
        price_usd: S(num(tm.current_price), src, matched.at),
        market_cap_usd: S(num(tm.market_cap), src, matched.at),
        volume24h_usd: S(num(tm.total_volume), src, matched.at),
        change24h_pct: S(num(tm.price_change_percentage_24h), src, matched.at),
        sparkline7d: S<number[]>(tm.sparkline_in_7d?.price ?? null, src + '&sparkline=true', matched.at),
      },
      wrappers,
      solana_volume24h_usd: S(solVol, 'computed: sum(/onchain/networks/solana/tokens/multi volume_usd.h24)', nowIso()),
      flows: null,
      flows_source: S<string>(null, 'computed', nowIso(), 'pending'),
      qualified_wallets: [],
      lp: [],
    });
  }
  if (unmapped.length) notes.push(`Tokens without a verified underlying (skipped): ${unmapped.join(', ')}`);
  log(`  underlyings: ${stocks.size} (${[...stocks.values()].map((s) => `${s.ticker}:${s.wrappers.length}`).join(' ')}); unmapped: ${unmapped.join(',') || '-'}`);
  return stocks;
}

// ======================================================================
// 2. Seeds
// ======================================================================
interface Seed { address: string; sources: Set<string>; labels: Set<string> }

async function collectSeeds(stocks: Map<string, StockEntry>) {
  log('\n[2] seeds');
  const seeds = new Map<string, Seed>();
  const add = (addr: string, src: string, label?: string | null) => {
    const s = seeds.get(addr) ?? { address: addr, sources: new Set(), labels: new Set() };
    s.sources.add(src);
    if (label) s.labels.add(label);
    seeds.set(addr, s);
  };
  for (const st of stocks.values()) {
    for (const w of st.wrappers) {
      for (const sort of TRADER_SORTS) {
        const { data } = await call('/onchain/networks/solana/tokens/{mint}/top_traders', () =>
          client.onchain.networks.tokens.topTraders.get(w.mint, { network_id: NETWORK, traders: '50', sort, include_address_label: true }),
        );
        for (const t of (data as any)?.data?.attributes?.traders ?? []) add(t.address, `top_traders:${w.symbol}:${sort}`, t.label ?? t.type);
      }
      const { data } = await call('/onchain/networks/solana/tokens/{mint}/top_holders', () =>
        client.onchain.networks.tokens.topHolders.get(w.mint, { network: NETWORK, holders: '40', include_pnl_details: true } as any),
      );
      for (const h of (data as any)?.data?.attributes?.holders ?? []) add(h.address, `top_holders:${w.symbol}`, h.label);
    }
  }
  log(`  distinct seed wallets: ${seeds.size}`);
  return seeds;
}

// ======================================================================
// 3. Wallets
// ======================================================================
async function fetchStockTrades(address: string, underlyingByMint: Map<string, string>) {
  const all: { ts: number }[] = [];
  const stock: StockTrade[] = [];
  let truncated = false;
  let pages = 0;
  let fetched_at = nowIso();
  const now = Math.floor(Date.now() / 1000);
  outer: for (let w = 0; w < SCORE.tradeLookbackDays / 30; w++) {
    const to = now - w * 30 * 86400;
    const from = to - 30 * 86400;
    let cursor: string | undefined;
    for (let p = 0; p < MAX_TRADE_PAGES_PER_WINDOW; p++) {
      const { data, at } = await call('/onchain/networks/solana/wallets/{address}/trades', () =>
        client.onchain.networks.wallets.trades.get(address, { network: NETWORK, from, to, per_page: 300, ...(cursor ? { cursor } : {}) } as any),
      );
      if (pages === 0) fetched_at = at;
      pages++;
      const rows: any[] = (data as any)?.data ?? [];
      for (const r of rows) {
        const a = r.attributes;
        all.push({ ts: Date.parse(a.block_timestamp) / 1000 });
        stock.push(...normalizeTrade(a, underlyingByMint));
      }
      cursor = (data as any)?.meta?.next_cursor ?? undefined;
      // Bot short-circuit: a full first page at bot pace already decides the flag.
      if (pages === 1 && rows.length === 300 && (tradesPerActiveDay(all) ?? 0) > FILTERS.maxTradesPerDay) {
        truncated = true;
        break outer;
      }
      if (!cursor) break;
      if (p === MAX_TRADE_PAGES_PER_WINDOW - 1) truncated = true;
    }
  }
  return { all, stock, truncated, pages, fetched_at };
}

async function buildWallets(seeds: Map<string, Seed>, stocks: Map<string, StockEntry>) {
  log('\n[3] wallets');
  const underlyingByMint = new Map<string, string>();
  const symbolByMint = new Map<string, string>();
  for (const s of stocks.values()) for (const w of s.wrappers) {
    underlyingByMint.set(w.mint, s.rwa_id);
    symbolByMint.set(w.mint, w.symbol);
  }
  const wallets: Record<string, WalletEntry> = {};

  const candidates = [...seeds.values()]
    .filter((s) => ![...s.labels].some((l) => (FILTERS.excludedLabels as readonly string[]).includes(l)))
    .sort((a, b) => b.sources.size - a.sources.size)
    .slice(0, MAX_WALLET_PNL);
  const excluded = [...seeds.values()].filter((s) => [...s.labels].some((l) => (FILTERS.excludedLabels as readonly string[]).includes(l)));
  log(`  wallet PnL for ${candidates.length} (excluded by label: ${excluded.length})`);

  for (const [i, seed] of candidates.entries()) {
    const a = seed.address;
    const { data, at } = await call('/onchain/wallets/{address}/pnl', () => client.onchain.wallets.pnl.get(a, { networks: NETWORK, per_page: 300 }));
    if (!data) continue;
    const attrs = (data as any).data?.attributes ?? {};
    const rows = (attrs.token_stats ?? []).filter((t: any) => underlyingByMint.has(t.address));
    const stats = rows.map((r: any) => ({ mint: r.address, symbol: symbolByMint.get(r.address) ?? r.symbol, s: parseTradeStats(r) }));
    const matched = stats.reduce((s: number, x: any) => s + matchedPnl(x.s), 0);
    const reported = stats.reduce((s: number, x: any) => s + x.s.realized_pnl_usd, 0);
    const coverage = aggregateCoverage(stats.map((x: any) => x.s));
    const buyUsd = stats.reduce((s: number, x: any) => s + x.s.total_buy_usd, 0);
    const sellUsd = stats.reduce((s: number, x: any) => s + x.s.total_sell_usd, 0);
    const tradeCount = stats.reduce((s: number, x: any) => s + x.s.total_buy_count + x.s.total_sell_count, 0);
    const pnlSrc = '/onchain/wallets/{address}/pnl?networks=solana';

    const entry: WalletEntry = {
      address: a,
      labels: [...seed.labels],
      status: 'unproven',
      flags: [],
      score: scoreWallet({ matchedPnlUsd: matched, overallRealizedUsd: num(attrs.total_realized_pnl_usd), closedLots: 0, activeSpanDays: null, consistency: null, flags: [] }),
      seed_sources: [...seed.sources],
      cg_reported_realized_total: S(num(attrs.total_realized_pnl_usd), pnlSrc, at),
      cg_reported_realized_stocks: S(reported, pnlSrc + ' (sum of token_stats.realized_pnl_usd, tokenized stocks)', at),
      matched_pnl_stocks: S(matched, 'computed: matchedPnl(' + pnlSrc + ')', at),
      cost_basis_coverage: S(coverage, 'computed: aggregateCoverage(' + pnlSrc + ')', at, 'no tokenized-stock sells'),
      stock_stats: stats.map((x: any) => ({
        mint: x.mint,
        symbol: x.symbol,
        reported_realized_usd: x.s.realized_pnl_usd,
        matched_pnl_usd: matchedPnl(x.s),
        coverage: costBasisCoverage(x.s),
        buy_count: x.s.total_buy_count,
        sell_count: x.s.total_sell_count,
        buy_usd: x.s.total_buy_usd,
        sell_usd: x.s.total_sell_usd,
        buy_qty: x.s.total_buy_token_amount,
        sell_qty: x.s.total_sell_token_amount,
      })),
      metrics: null,
      holdings: null,
      transfers_in: null,
      recent_trades: [],
      follow: null,
      lp_positions: [],
    };

    // Cheap pre-filter from PnL stats alone (no trade calls).
    const pre = classifyWallet({ costBasisCoverage: coverage, buyUsd, sellUsd, tradeCount, tradesPerActiveDay: null, medianHoldSeconds: null, wrapperArbShare: null, labels: entry.labels });
    if (stats.length === 0) {
      entry.status = 'unproven';
      entry.score.reasons.unshift('No tokenized-stock activity in CoinGecko wallet PnL.');
    } else if (pre.length || matched <= 0) {
      entry.flags = pre;
      entry.score = scoreWallet({ matchedPnlUsd: matched, overallRealizedUsd: num(attrs.total_realized_pnl_usd), closedLots: 0, activeSpanDays: null, consistency: null, flags: pre });
      entry.status = pre.length ? 'flagged' : 'unprofitable';
      entry.score.status = entry.status;
      if (!pre.length) entry.score.reasons.unshift(`Matched PnL on tokenized stocks is ${matched.toFixed(0)} USD (≤ 0), so trade history was not fetched.`);
    } else {
      // Survivor: fetch trade history and compute behavioural metrics.
      const tr = await fetchStockTrades(a, underlyingByMint);
      const lotsByMint = new Map<string, StockTrade[]>();
      for (const t of tr.stock) if (!t.wrapper_swap) lotsByMint.set(t.mint, [...(lotsByMint.get(t.mint) ?? []), t]);
      const closed = [...lotsByMint.values()].flatMap((ts) => fifoLots(ts).closed);
      const tsrc = '/onchain/networks/solana/wallets/{address}/trades (last ' + SCORE.tradeLookbackDays + 'd)';
      const m = {
        closed: closed.length,
        hold: medianHoldSeconds(closed),
        cons: profitableLotShare(closed),
        span: activeSpanDays(tr.stock),
        tpd: tradesPerActiveDay(tr.all),
        arb: tr.stock.length ? tr.stock.filter((t) => t.wrapper_swap).length / tr.stock.length : null,
      };
      entry.metrics = {
        closed_lots: S(m.closed, 'computed: fifoLots(' + tsrc + ')', tr.fetched_at),
        median_hold_seconds: S(m.hold, 'computed: medianHoldSeconds(' + tsrc + ')', tr.fetched_at, 'no closed lots in window'),
        consistency: S(m.cons, 'computed: profitableLotShare(' + tsrc + ')', tr.fetched_at, 'no closed lots in window'),
        active_span_days: S(m.span, 'computed: activeSpanDays(' + tsrc + ')', tr.fetched_at, 'no stock trades in window'),
        trades_per_active_day: S(m.tpd, 'computed: tradesPerActiveDay(' + tsrc + ', all tokens)', tr.fetched_at, 'no trades in window'),
        wrapper_arb_share: S(m.arb, 'computed: share of wrapper-to-wrapper legs (' + tsrc + ')', tr.fetched_at, 'no stock trades in window'),
        trade_history_truncated: tr.truncated,
      };
      entry.flags = classifyWallet({ costBasisCoverage: coverage, buyUsd, sellUsd, tradeCount, tradesPerActiveDay: m.tpd, medianHoldSeconds: m.hold, wrapperArbShare: m.arb, labels: entry.labels });
      entry.score = scoreWallet({ matchedPnlUsd: matched, overallRealizedUsd: num(attrs.total_realized_pnl_usd), closedLots: m.closed, activeSpanDays: m.span, consistency: m.cons, flags: entry.flags });
      entry.status = entry.score.status;
      if (tr.truncated) entry.score.reasons.push('Trade history truncated (page cap); metrics use the most recent trades only.');
      const nowS = Date.now() / 1000;
      entry.recent_trades = tr.stock.filter((t) => t.ts >= nowS - FOLLOW.recentDays * 86400).sort((x, y) => y.ts - x.ts).slice(0, 200);
      // Follow-cost uses a longer window, uncapped; kept in memory only (stored as follow.trades for proven wallets).
      followSource.set(a, tr.stock.filter((t) => t.ts >= nowS - FOLLOW.lookbackDays * 86400 && !t.wrapper_swap));
      // Closed lots for the luck test and out-of-sample check (lib/walletEvidence.ts); 8 significant digits keep the file small.
      entry.lots = closed.map((l) => [l.qty, l.buy_ts, l.sell_ts, l.buy_price, l.sell_price].map((x) => Number(x.toPrecision(8))) as LotTuple);
    }
    wallets[a] = entry;
    if ((i + 1) % 25 === 0) log(`  …${i + 1}/${candidates.length}`);
  }
  for (const s of excluded) {
    if (wallets[s.address]) continue;
    // Kept so the UI can explain the exclusion; no extra calls.
    wallets[s.address] = {
      address: s.address,
      labels: [...s.labels],
      status: 'flagged',
      flags: classifyWallet({ costBasisCoverage: null, buyUsd: 0, sellUsd: 0, tradeCount: 0, tradesPerActiveDay: null, medianHoldSeconds: null, wrapperArbShare: null, labels: [...s.labels] }),
      score: scoreWallet({ matchedPnlUsd: 0, overallRealizedUsd: null, closedLots: 0, activeSpanDays: null, consistency: null, flags: [] }),
      seed_sources: [...s.sources],
      cg_reported_realized_total: S<number>(null, '/onchain/wallets/{address}/pnl', nowIso(), 'not fetched: excluded by CoinGecko label'),
      cg_reported_realized_stocks: S<number>(null, '/onchain/wallets/{address}/pnl', nowIso(), 'not fetched: excluded by CoinGecko label'),
      matched_pnl_stocks: S<number>(null, 'computed', nowIso(), 'not fetched: excluded by CoinGecko label'),
      cost_basis_coverage: S<number>(null, 'computed', nowIso(), 'not fetched: excluded by CoinGecko label'),
      stock_stats: [],
      metrics: null,
      holdings: null,
      transfers_in: null,
      recent_trades: [],
      follow: null,
      lp_positions: [],
    };
    wallets[s.address].status = 'flagged';
    wallets[s.address].score.status = 'flagged';
    wallets[s.address].score.reasons = wallets[s.address].flags.map((f) => f.reason);
  }

  // Detail calls: holdings + transfers for qualified/unproven survivors, plus a few cost-basis examples.
  const detail = [
    ...Object.values(wallets).filter((w) => w.metrics && (w.status === 'qualified' || w.status === 'unproven')),
    ...Object.values(wallets).filter((w) => w.flags.some((f) => f.code === 'low_cost_basis')).sort((x, y) => (y.cg_reported_realized_stocks.value ?? 0) - (x.cg_reported_realized_stocks.value ?? 0)).slice(0, 10),
  ].slice(0, MAX_DETAIL_WALLETS);
  log(`  holdings/transfers for ${detail.length} wallets`);
  for (const w of detail) {
    const b = await call('/onchain/wallets/{address}/balances', () => client.onchain.wallets.balances.get(w.address, { networks: NETWORK, per_page: 100 } as any));
    if (b.data) {
      const rows = ((b.data as any).data?.attributes?.balances ?? []).filter((x: any) => underlyingByMint.has(x.address));
      w.holdings = S(
        rows.map((x: any) => ({ mint: x.address, symbol: symbolByMint.get(x.address) ?? x.symbol, balance: Number(x.balance ?? 0), price_usd: num(x.price_usd), value_usd: num(x.value_usd) })),
        '/onchain/wallets/{address}/balances?networks=solana',
        b.at,
      );
    }
    const t = await call('/onchain/networks/solana/wallets/{address}/transfers', () =>
      client.onchain.networks.wallets.transfers.get(w.address, { network: NETWORK, direction: 'in', per_page: 300 } as any),
    );
    if (t.data) {
      const agg = new Map<string, { mint: string; symbol: string; qty: number; count: number }>();
      for (const r of (t.data as any).data ?? []) {
        const x = r.attributes;
        if (!underlyingByMint.has(x.token_address)) continue;
        const cur = agg.get(x.token_address) ?? { mint: x.token_address, symbol: symbolByMint.get(x.token_address) ?? x.symbol, qty: 0, count: 0 };
        cur.qty += Number(x.amount ?? 0);
        cur.count++;
        agg.set(x.token_address, cur);
      }
      w.transfers_in = S([...agg.values()], '/onchain/networks/solana/wallets/{address}/transfers?direction=in (last 7d default window)', t.at);
    }
  }
  const counts = Object.values(wallets).reduce<Record<string, number>>((c, w) => ((c[w.status] = (c[w.status] ?? 0) + 1), c), {});
  log('  status counts:', JSON.stringify(counts));
  return wallets;
}

// ======================================================================
// 4. Flows
// ======================================================================
function buildFlows(stocks: Map<string, StockEntry>, wallets: Record<string, WalletEntry>) {
  log('\n[4] flows');
  const underlyingByMint = new Map<string, string>();
  for (const s of stocks.values()) for (const w of s.wrappers) underlyingByMint.set(w.mint, s.rwa_id);
  const qualified = Object.values(wallets).filter((w) => w.status === 'qualified');
  const trades: WalletTrade[] = qualified.flatMap((w) => w.recent_trades.map((t) => ({ ...t, wallet: w.address })));
  const flows = netFlows(trades, underlyingByMint, Math.floor(Date.now() / 1000));
  const at = nowIso();
  for (const s of stocks.values()) {
    s.flows = flows[s.rwa_id] ?? null;
    s.flows_source = S<string>('qualified wallets', 'computed: netFlows(/onchain/networks/solana/wallets/{address}/trades, qualified wallets only)', at);
    s.qualified_wallets = qualified.filter((w) => w.stock_stats.some((x) => underlyingByMint.get(x.mint) === s.rwa_id)).map((w) => w.address);
  }
  log(`  qualified wallets: ${qualified.length}; trades used: ${trades.length}`);
}

// ======================================================================
// 5. Meteora DLMM LP (CoinGecko pools → Solana RPC owners → Meteora position PnL)
// ======================================================================
async function buildLp(stocks: Map<string, StockEntry>, wallets: Record<string, WalletEntry>) {
  log('\n[5] LP');
  for (const s of stocks.values()) {
    const pools: { address: string; name: string; mint: string; quote: string; reserve: number; at: string }[] = [];
    for (const w of s.wrappers) {
      const { data, at } = await call('/onchain/networks/solana/tokens/{mint}/pools', () => client.onchain.networks.tokens.pools.get(w.mint, { network: NETWORK } as any));
      const list: any[] = (data as any)?.data ?? [];
      const top = list[0];
      if (top) w.top_pool = { address: top.attributes.address, dex: top.relationships?.dex?.data?.id ?? '?', reserve_usd: Number(top.attributes.reserve_in_usd ?? 0) };
      for (const p of list) {
        if (p.relationships?.dex?.data?.id !== 'meteora') continue;
        // Only stock-as-base pools quoted in USDC/USDT/SOL: wrapper/wrapper and stock-as-quote pools have no clear stance.
        const base = String(p.relationships?.base_token?.data?.id ?? '').replace(/^solana_/, '');
        const quote = QUOTES[String(p.relationships?.quote_token?.data?.id ?? '').replace(/^solana_/, '')];
        if (base !== w.mint || !quote) continue;
        const reserve = Number(p.attributes.reserve_in_usd ?? 0);
        if (reserve >= LP_MIN_RESERVE && !pools.some((x) => x.address === p.attributes.address))
          pools.push({ address: p.attributes.address, name: p.attributes.name, mint: w.mint, quote, reserve, at });
      }
    }
    const chosen = pools.sort((a, b) => b.reserve - a.reserve).slice(0, LP_POOLS_PER_STOCK);
    for (const p of chosen) {
      const info = await meteora(`/pools/${p.address}`);
      if (!info) continue; // not a DLMM pool
      const accts = await rpc<any[]>('getProgramAccounts', [DLMM_PROGRAM, { encoding: 'base64', dataSlice: { offset: 40, length: 32 }, filters: [{ memcmp: { offset: 8, bytes: p.address } }] }]);
      if (!accts) continue;
      const owners = [...new Set(accts.map((x) => b58(Buffer.from(x.account.data[0], 'base64'))))];
      const refW = s.wrappers.find((w) => w.mint === p.mint)!;
      const refPrice = refW.price_usd.value;
      const positions: LpPositionEntry[] = [];
      const lpAt = nowIso();
      for (const o of owners.slice(0, LP_MAX_OWNERS_PER_POOL)) {
        const r = await meteora<any>(`/positions/${p.address}/pnl?user=${o}&status=open`);
        for (const x of r?.positions ?? []) {
          const min = Number(x.minPrice);
          const max = Number(x.maxPrice);
          const active = Number(x.poolActivePrice);
          const usd = rangeToUsd(min, max, active, refPrice);
          positions.push({
            owner: o,
            pool: p.address,
            position: x.positionAddress,
            min_price: min,
            max_price: max,
            pool_active_price: active,
            quote_symbol: p.quote,
            min_price_usd: usd?.min ?? null,
            max_price_usd: usd?.max ?? null,
            is_out_of_range: !!x.isOutOfRange,
            stance: rangeStance(min, max, active), // same units as the range
            pnl_usd: num(x.pnlUsd),
            pnl_pct: num(x.pnlPctChange),
            created_at: num(x.createdAt),
            owner_status: wallets[o]?.status ?? null,
          });
        }
      }
      const entry: LpPoolEntry = {
        address: p.address,
        name: p.name,
        mint: p.mint,
        reserve_usd: S(p.reserve, '/onchain/networks/solana/tokens/{mint}/pools', p.at),
        reference_price: S(refPrice, '/onchain/networks/solana/tokens/multi (CoinGecko reference price)', refW.price_usd.fetched_at),
        positions,
        owners_total: owners.length,
        owners_checked: Math.min(owners.length, LP_MAX_OWNERS_PER_POOL),
        summary: lpStanceSummary(positions.map((x) => ({ owner: x.owner, minPrice: x.min_price, maxPrice: x.max_price })), Number(positions[0]?.pool_active_price ?? 0)),
        quote_symbol: p.quote,
        fetched_at: lpAt,
      };
      s.lp.push(entry);
      for (const x of positions) if (wallets[x.owner]) wallets[x.owner].lp_positions.push(x);
      log(`  ${s.ticker} ${p.name} ${p.address.slice(0, 6)}…: owners ${owners.length}, open positions ${positions.length}`);
    }
  }
}

// ======================================================================
// 6. Follow-cost (CoinGecko token minute OHLCV)
// ======================================================================
async function fetchMinuteCandles(mint: string, sinceTs: number): Promise<{ candles: Candle[]; at: string }> {
  const out: Candle[] = [];
  let before: number | undefined;
  let at = nowIso();
  // 1000 minute candles per call: enough pages to reach back over the whole follow window.
  const maxPages = Math.ceil((FOLLOW.lookbackDays * 1440) / 1000) + 2;
  for (let i = 0; i < maxPages; i++) {
    const r = await call('/onchain/networks/solana/tokens/{mint}/ohlcv/minute', () =>
      client.onchain.networks.tokens.ohlcv.getTimeframe('minute', { network: NETWORK, token_address: mint, aggregate: 1, limit: 1000, ...(before ? { before_timestamp: before } : {}) } as any),
    );
    if (i === 0) at = r.at;
    const list = ((r.data as any)?.data?.attributes?.ohlcv_list ?? []) as Candle[];
    if (!list.length) break;
    out.push(...list);
    const oldest = Math.min(...list.map((c) => c[0]));
    if (oldest <= sinceTs) break;
    before = oldest - 1;
  }
  return { candles: out, at };
}

/** Both-sides reserve equivalent across all the token's Solana pools (Jupiter routes across them):
 * CoinGecko total_reserve_in_usd counts the token side only, so double it. */
function reserveForSlippage(w: WrapperEntry | undefined): number | null {
  const r = w?.reserve_usd.value;
  return r && r > 0 ? 2 * r : null;
}

async function buildFollow(stocks: Map<string, StockEntry>, wallets: Record<string, WalletEntry>) {
  log('\n[6] follow-cost');
  const wrapperByMint = new Map<string, WrapperEntry>();
  for (const s of stocks.values()) for (const w of s.wrappers) wrapperByMint.set(w.mint, w);
  const qualified = Object.values(wallets).filter((w) => w.status === 'qualified' && followSource.get(w.address)?.length);
  const mints = [...new Set(qualified.flatMap((w) => followSource.get(w.address)!.map((t) => t.mint)))];
  const since = Math.floor(Date.now() / 1000) - FOLLOW.lookbackDays * 86400 - 3600;
  const candlesByMint = new Map<string, Candle[]>();
  for (const m of mints) candlesByMint.set(m, (await fetchMinuteCandles(m, since)).candles);
  const nowTs = Math.floor(Date.now() / 1000);
  for (const w of qualified) {
    const trades: FollowTradeEntry[] = [];
    for (const t of mergeFills(followSource.get(w.address)!)) {
      const candles = candlesByMint.get(t.mint) ?? [];
      const now = priceAt(candles, nowTs, 6 * 3600)?.price ?? wrapperByMint.get(t.mint)?.price_usd.value ?? null;
      if (now == null) continue;
      const entries: Record<string, number | null> = {};
      for (const d of FOLLOW.delaysMin) entries[d] = priceAt(candles, t.ts + d * 60)?.price ?? null;
      trades.push({ tx: t.tx, mint: t.mint, side: t.side, ts: t.ts, leader_price: t.price_usd, usd: t.usd, entries, now_price: now, reserve_usd: reserveForSlippage(wrapperByMint.get(t.mint)) });
    }
    w.follow = { trades, stats_by_delay: followStatsFromEntries(trades, FOLLOW.delaysMin, DEFAULT_FOLLOW_SIZE), default_size_usd: DEFAULT_FOLLOW_SIZE };
  }
  log(`  mints with candles: ${mints.length}; wallets: ${qualified.length}`);
}

// ======================================================================
(async () => {
  const t0 = Date.now();
  const stocks = await buildUniverse();
  const seeds = await collectSeeds(stocks);
  const wallets = await buildWallets(seeds, stocks);
  buildFlows(stocks, wallets);
  await buildLp(stocks, wallets);
  await buildFollow(stocks, wallets);

  const snap: Snapshot = {
    version: 1,
    generated_at: nowIso(),
    config: { FILTERS, SCORE, FOLLOW, GUARD, UNIVERSE_TOKENS, TRADER_SORTS, MAX_WALLET_PNL, LP_POOLS_PER_STOCK, LP_MIN_RESERVE, LP_MAX_OWNERS_PER_POOL },
    calls,
    stocks: [...stocks.values()].sort((a, b) => (b.solana_volume24h_usd.value ?? 0) - (a.solana_volume24h_usd.value ?? 0)),
    wallets,
    errors,
    notes,
  };
  mkdirSync('data/snapshot', { recursive: true });
  // Keep the last good Raydium/Orca LP data until snapshot:clmm replaces it (see carryForwardLp).
  const prevPath = 'data/snapshot/latest.json';
  carryForwardLp(existsSync(prevPath) ? (JSON.parse(readFileSync(prevPath, 'utf8')) as Snapshot) : null, snap);
  applyEvidence(snap);
  const body = JSON.stringify(snap);
  writeFileSync('data/snapshot/latest.json', body);
  writeFileSync(`data/snapshot/snapshot-${snap.generated_at.replace(/[:.]/g, '-')}.json`, body);
  log(`\ndone in ${Math.round((Date.now() - t0) / 1000)}s; calls ${JSON.stringify(calls)}; errors ${errors.length}; size ${(body.length / 1e6).toFixed(2)} MB`);
})();
