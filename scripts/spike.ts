/**
 * Phase 1 data spike. Proves which endpoints return usable data for Solana
 * tokenized stocks before we build anything.
 *
 *   npm run spike            # full run (needs COINGECKO_PRO_API_KEY in .env.local)
 *   npm run spike -- --only=universe,meteora
 *
 * Raw responses -> data/spike/*.json (git-ignored). Summary -> data/spike/_summary.json.
 * The API key is never printed.
 */
import { config as loadEnv } from 'dotenv';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Coingecko from '@coingecko/coingecko-typescript';

loadEnv({ path: '.env.local' });

const OUT = 'data/spike';
mkdirSync(OUT, { recursive: true });

// ---------- fixtures (verified earlier with keyless calls) ----------
const MU = {
  coinId: 'micron-technology-backpack-securities',
  mint: 'MUxEsUKSMACyw5fZf68wxf5FLnZVhtU9CwH8uNNGay1',
  meteoraPool: '13MEx6gjRadJNUdmToaGSzgeWHLH7FzScUQS9Mc5nYF5',
};
const NETWORK = 'solana';
const METEORA = 'https://dlmm.datapi.meteora.ag';

// ---------- client ----------
const hasPro = !!process.env.COINGECKO_PRO_API_KEY;
const client = hasPro
  ? new Coingecko({
      proAPIKey: process.env.COINGECKO_PRO_API_KEY,
      environment: 'pro',
      maxRetries: 3,
    })
  : // Keyless: public endpoints only (no /onchain). Header explicitly omitted per SDK.
    new Coingecko({
      environment: 'demo',
      maxRetries: 2,
      defaultHeaders: { 'x-cg-demo-api-key': null },
    });

// Throttle: pro 300ms gap (~200 RPM, well under 500). Keyless is per-IP and tight.
const GAP_MS = hasPro ? 300 : 4000;
let last = 0;
let calls = 0;
async function throttle() {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  calls++;
}

function save(name: string, data: unknown) {
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(data, null, 2));
}

type Result = { check: string; endpoint: string; ok: boolean; status?: number | string; note?: string; fields?: string[] };
const results: Result[] = [];

/** Call a CoinGecko SDK method, save raw response, record outcome. Never throws. */
async function cg<T>(check: string, endpoint: string, file: string, fn: () => Promise<T>): Promise<T | null> {
  await throttle();
  try {
    const r = await fn();
    save(file, r);
    results.push({ check, endpoint, ok: true });
    return r;
  } catch (err) {
    let status: number | string = 'error';
    let note = '';
    if (err instanceof Coingecko.RateLimitError) {
      status = 429;
      note = 'rate limited';
    } else if (err instanceof Coingecko.NotFoundError) {
      status = 404;
      note = String((err as Error).message).slice(0, 200);
    } else if (err instanceof Coingecko.APIError) {
      status = err.status ?? 'api-error';
      note = String(err.message).slice(0, 200);
    } else {
      note = String((err as Error)?.message ?? err).slice(0, 200);
    }
    save(file, { error: { status, note } });
    results.push({ check, endpoint, ok: false, status, note });
    console.warn(`  ✗ ${endpoint} -> ${status} ${note}`);
    return null;
  }
}

async function meteora(check: string, path: string, file: string) {
  await throttle();
  try {
    const res = await fetch(`${METEORA}${path}`, { headers: { accept: 'application/json' } });
    const body = await res.json().catch(() => null);
    save(file, { status: res.status, body });
    results.push({ check, endpoint: `meteora ${path.split('?')[0]}`, ok: res.ok, status: res.status });
    if (!res.ok) console.warn(`  ✗ meteora ${path} -> ${res.status}`);
    return res.ok ? body : null;
  } catch (err) {
    results.push({ check, endpoint: `meteora ${path}`, ok: false, note: String(err) });
    return null;
  }
}

/** Which keys are present and non-null across an array of records. */
function fieldCoverage(rows: Record<string, unknown>[]): Record<string, string> {
  const keys = new Set<string>();
  rows.forEach((r) => Object.keys(r).forEach((k) => keys.add(k)));
  const out: Record<string, string> = {};
  for (const k of keys) {
    const n = rows.filter((r) => r[k] !== null && r[k] !== undefined && r[k] !== '').length;
    out[k] = `${n}/${rows.length}`;
  }
  return out;
}

const only = (process.argv.find((a) => a.startsWith('--only='))?.split('=')[1] ?? '').split(',').filter(Boolean);
const run = (name: string) => only.length === 0 || only.includes(name);

// ---------- 1. Universe ----------
type UniToken = { coinId: string; symbol: string; name: string; issuer: string; mint: string; volume24h: number | null; price: number | null };
let universe: UniToken[] = [];

async function checkUniverse() {
  console.log('\n[1] Universe');
  const issuers = (await cg('universe', '/rwas/issuers/list', 'u_rwas_issuers_list', () => client.rwas.issuers.getList())) as any[] | null;
  const wanted = (issuers ?? []).filter((i) => /backpack|xstock|ondo/i.test(`${i.id} ${i.name}`));
  console.log('  issuers matched:', wanted.map((i) => i.id).join(', ') || '(none)');

  const byCoin = new Map<string, UniToken>();
  for (const iss of wanted) {
    const d = (await cg('universe', '/rwas/issuers/{id}', `u_issuer_${iss.id}`, () => client.rwas.issuers.getID(iss.id))) as any;
    for (const t of d?.tokens ?? []) {
      const mint = t.platforms?.solana;
      if (!mint) continue;
      byCoin.set(t.id, { coinId: t.id, symbol: t.symbol, name: t.name, issuer: iss.id, mint, volume24h: null, price: null });
    }
  }

  // Categories, for comparison with the issuer route and to catch tokens issuers miss.
  const cats = (await cg('universe', '/coins/categories/list', 'u_categories_list', () => client.coins.categories.getList())) as any[] | null;
  const stockCats = (cats ?? []).filter((c) => /backpack|xstock|ondo|tokenized.?stock/i.test(`${c.category_id} ${c.name}`));
  console.log('  categories matched:', stockCats.map((c) => c.category_id).join(', ') || '(none)');
  const catCounts: Record<string, number> = {};
  const missingMint: string[] = [];
  for (const c of stockCats) {
    const rows: any[] = [];
    for (let page = 1; page <= 3; page++) {
      const r = (await cg('universe', '/coins/markets?category', `u_markets_${c.category_id}_p${page}`, () =>
        client.coins.markets.get({ vs_currency: 'usd', category: c.category_id, per_page: 250, page, order: 'volume_desc' }),
      )) as any[] | null;
      if (!r?.length) break;
      rows.push(...r);
      if (r.length < 250) break;
    }
    catCounts[c.category_id] = rows.length;
    for (const m of rows) {
      const u = byCoin.get(m.id);
      if (u) {
        u.volume24h = m.total_volume ?? null;
        u.price = m.current_price ?? null;
      } else missingMint.push(m.id);
    }
  }

  // Coins seen in a category but not via an issuer: resolve Solana mint from /coins/{id} (cap to keep calls sane).
  const toResolve = [...new Set(missingMint)].slice(0, hasPro ? 40 : 5);
  let resolved = 0;
  for (const id of toResolve) {
    const c = (await cg('universe', '/coins/{id}', `u_coin_${id}`, () =>
      client.coins.getID(id, { localization: false, tickers: false, community_data: false, developer_data: false, sparkline: false } as any),
    )) as any;
    const mint = c?.platforms?.solana;
    if (mint) {
      resolved++;
      byCoin.set(id, {
        coinId: id,
        symbol: c.symbol,
        name: c.name,
        issuer: '(category)',
        mint,
        volume24h: c.market_data?.total_volume?.usd ?? null,
        price: c.market_data?.current_price?.usd ?? null,
      });
    }
  }

  const all = [...byCoin.values()];
  universe = all.filter((t) => t.volume24h != null).sort((a, b) => (b.volume24h ?? 0) - (a.volume24h ?? 0)).slice(0, 25);
  save('universe_top25', universe);
  console.log(`  tokens with solana mint: ${all.length}; with 24h volume: ${all.filter((t) => t.volume24h != null).length}`);
  console.log(`  category counts: ${JSON.stringify(catCounts)}; category-only coins checked: ${toResolve.length}, had solana mint: ${resolved}`);
  console.log('  top 25:', universe.map((t) => `${t.symbol}(${t.issuer.replace('-ecosystem', '')}) $${Math.round(t.volume24h ?? 0)}`).join(' | '));

  // Wrapper mapping: does /rwas/{id}?tokens=true list all wrappers for one underlying (MU)?
  const rwas = (await cg('universe', '/rwas/list', 'u_rwas_list', () => client.rwas.getList())) as any[] | null;
  const stocks = (rwas ?? []).filter((r) => r.asset_type === 'stock');
  console.log(`  rwas: ${rwas?.length ?? 0} total, ${stocks.length} stocks`);
  const mu = stocks.find((r) => /^mu$/i.test(r.symbol)) ?? stocks.find((r) => /micron/i.test(r.name));
  if (mu) {
    const d = (await cg('universe', '/rwas/{id}?tokens', `u_rwa_${mu.id}`, () =>
      client.rwas.getID(mu.id, { tokens: true, tokenized_market_data: true } as any),
    )) as any;
    console.log(`  MU wrappers via /rwas/${mu.id}:`, (d?.tokens ?? []).map((t: any) => `${t.symbol}[${t.issuer_details?.id}] sol=${t.platforms?.solana ? 'y' : 'n'}`).join(', '));
  } else console.log('  MU not found in /rwas/list stocks');
}

// ---------- 2. Smart-money seeds ----------
let seedWallets: { address: string; mint: string; symbol: string; realized: number }[] = [];

async function checkSeeds() {
  console.log('\n[2] Seeds (top_traders / top_holders)');
  if (!hasPro) return console.log('  skipped: needs Analyst key');
  const targets = universe.length ? universe.slice(0, 5) : [{ symbol: 'MU', mint: MU.mint } as UniToken];
  if (!targets.find((t) => t.mint === MU.mint)) targets.push({ symbol: 'MU', mint: MU.mint } as UniToken);
  const coverage: Record<string, unknown> = {};
  for (const t of targets) {
    const tr = (await cg('seeds', '/onchain/networks/solana/tokens/{mint}/top_traders', `s_top_traders_${t.symbol}`, () =>
      client.onchain.networks.tokens.topTraders.get(t.mint, { network_id: NETWORK, traders: '50', sort: 'realized_pnl_usd_desc', include_address_label: true }),
    )) as any;
    const traders: any[] = tr?.data?.attributes?.traders ?? [];
    coverage[`top_traders_${t.symbol}`] = { n: traders.length, fields: fieldCoverage(traders) };
    for (const w of traders) seedWallets.push({ address: w.address, mint: t.mint, symbol: t.symbol, realized: Number(w.realized_pnl_usd ?? 0) });
    const labels = traders.map((w) => w.label || w.type || w.name).filter(Boolean);
    console.log(`  ${t.symbol}: ${traders.length} traders; labelled: ${labels.length} ${labels.length ? `(e.g. ${[...new Set(labels)].slice(0, 5).join(', ')})` : ''}`);

    const th = (await cg('seeds', '/onchain/networks/solana/tokens/{mint}/top_holders', `s_top_holders_${t.symbol}`, () =>
      client.onchain.networks.tokens.topHolders.get(t.mint, { network: NETWORK, holders: '40', include_pnl_details: true } as any),
    )) as any;
    const holders: any[] = th?.data?.attributes?.holders ?? [];
    coverage[`top_holders_${t.symbol}`] = { n: holders.length, last_updated_at: th?.data?.attributes?.last_updated_at, fields: fieldCoverage(holders) };
  }
  save('s_field_coverage', coverage);
  // Distinct seed wallets ranked by realized PnL on their token.
  const best = new Map<string, (typeof seedWallets)[number]>();
  for (const w of seedWallets) if (!best.has(w.address) || best.get(w.address)!.realized < w.realized) best.set(w.address, w);
  seedWallets = [...best.values()].sort((a, b) => b.realized - a.realized);
  save('s_seed_wallets', seedWallets);
  console.log(`  distinct seed wallets: ${seedWallets.length}`);
}

// ---------- 3. Wallet endpoints ----------
async function checkWallets() {
  console.log('\n[3] Wallet endpoints');
  if (!hasPro) return console.log('  skipped: needs Analyst key');
  const picks = seedWallets.slice(0, 3);
  if (!picks.length) return console.log('  no seed wallets');
  const stockMints = new Set(universe.map((u) => u.mint).concat(MU.mint));
  const summary: any[] = [];
  for (const w of picks) {
    const a = w.address;
    const pnl = (await cg('wallets', '/onchain/wallets/{address}/pnl', `w_pnl_${a.slice(0, 6)}`, () =>
      client.onchain.wallets.pnl.get(a, { networks: NETWORK, per_page: 300 }),
    )) as any;
    const stats: any[] = pnl?.data?.attributes?.token_stats ?? [];
    const stockStats = stats.filter((s) => stockMints.has(s.address));

    const bal = (await cg('wallets', '/onchain/wallets/{address}/balances', `w_bal_${a.slice(0, 6)}`, () =>
      client.onchain.wallets.balances.get(a, { networks: NETWORK, per_page: 100 } as any),
    )) as any;
    const bals: any[] = bal?.data?.attributes?.balances ?? [];
    const stockBals = bals.filter((b) => stockMints.has(b.address));

    const tr = (await cg('wallets', '/onchain/networks/{network}/wallets/{address}/trades', `w_trades_${a.slice(0, 6)}`, () =>
      client.onchain.networks.wallets.trades.get(a, { network: NETWORK, per_page: 300 } as any),
    )) as any;
    const trades: any[] = (tr?.data ?? []).map((d: any) => d.attributes);
    const stockTrades = trades.filter((t) => stockMints.has(t.from_token_address) || stockMints.has(t.to_token_address));

    // Token-filtered trades for the seed's own token (longer lookback via from/to, max 30d window).
    const to = Math.floor(Date.now() / 1000);
    const from = to - 30 * 86400;
    const trTok = (await cg('wallets', '/onchain/networks/{network}/wallets/{address}/trades?token&from&to', `w_trades_tok_${a.slice(0, 6)}`, () =>
      client.onchain.networks.wallets.trades.get(a, { network: NETWORK, token: w.mint, from, to, per_page: 300 } as any),
    )) as any;

    const xf = (await cg('wallets', '/onchain/networks/{network}/wallets/{address}/transfers', `w_transfers_${a.slice(0, 6)}`, () =>
      client.onchain.networks.wallets.transfers.get(a, { network: NETWORK, per_page: 100 } as any),
    )) as any;
    const transfers: any[] = (xf?.data ?? []).map((d: any) => d.attributes);

    summary.push({
      wallet: a,
      seed_token: w.symbol,
      pnl: {
        total_realized: pnl?.data?.attributes?.total_realized_pnl_usd,
        total_unrealized: pnl?.data?.attributes?.total_unrealized_pnl_usd,
        total_tokens: pnl?.data?.attributes?.total_tokens,
        stock_tokens_in_stats: stockStats.length,
        stock_stat_fields: fieldCoverage(stockStats),
      },
      balances: { n: bals.length, stock_n: stockBals.length, stock_priced: stockBals.filter((b) => b.price_usd != null).length },
      trades_7d: { n: trades.length, stock_n: stockTrades.length, next_cursor: !!tr?.meta?.next_cursor, fields: fieldCoverage(stockTrades.length ? stockTrades : trades) },
      trades_token_30d: { n: trTok?.data?.length ?? 0, next_cursor: !!trTok?.meta?.next_cursor },
      transfers: { n: transfers.length, stock_n: transfers.filter((t) => stockMints.has(t.token_address)).length },
    });
    console.log(
      `  ${a.slice(0, 6)}… (${w.symbol}): pnl stock-tokens ${stockStats.length}/${stats.length}; bal stock ${stockBals.length}/${bals.length}; trades7d stock ${stockTrades.length}/${trades.length}; trades30d(${w.symbol}) ${trTok?.data?.length ?? 0}; transfers ${transfers.length}`,
    );
  }
  save('w_summary', summary);
}

// ---------- 4. Price data for follow-cost ----------
async function checkPrices() {
  console.log('\n[4] Price data (OHLCV, trades) for MU');
  if (!hasPro) return console.log('  skipped: /onchain needs a key');
  const pools = (await cg('prices', '/onchain/networks/{network}/tokens/{mint}/pools', 'p_mu_pools', () =>
    client.onchain.networks.tokens.pools.get(MU.mint, { network: NETWORK } as any),
  )) as any;
  const pl: any[] = pools?.data ?? [];
  console.log('  MU pools:', pl.slice(0, 6).map((p) => `${p.attributes.name} dex=${p.relationships?.dex?.data?.id} res=$${Math.round(Number(p.attributes.reserve_in_usd ?? 0))}`).join(' | '));

  const pm = (await cg('prices', '/onchain/networks/{network}/pools/{pool}/ohlcv/minute', 'p_mu_pool_ohlcv_minute', () =>
    client.onchain.networks.pools.ohlcv.getTimeframe('minute', { network: NETWORK, pool_address: MU.meteoraPool, aggregate: 1, limit: 1000 } as any),
  )) as any;
  const ph = (await cg('prices', '/onchain/networks/{network}/pools/{pool}/ohlcv/hour', 'p_mu_pool_ohlcv_hour', () =>
    client.onchain.networks.pools.ohlcv.getTimeframe('hour', { network: NETWORK, pool_address: MU.meteoraPool, aggregate: 1, limit: 1000 } as any),
  )) as any;
  const tm = (await cg('prices', '/onchain/networks/{network}/tokens/{mint}/ohlcv/minute', 'p_mu_token_ohlcv_minute', () =>
    client.onchain.networks.tokens.ohlcv.getTimeframe('minute', { network: NETWORK, token_address: MU.mint, aggregate: 1, limit: 1000 } as any),
  )) as any;
  const span = (l: number[][] | undefined) => {
    if (!l?.length) return 'empty';
    const ts = l.map((r) => r[0]);
    const gaps = ts.slice(1).map((t, i) => ts[i] - t);
    return `${l.length} candles, ${new Date(Math.min(...ts) * 1000).toISOString()} → ${new Date(Math.max(...ts) * 1000).toISOString()}, median gap ${gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? '-'}s`;
  };
  console.log('  pool minute:', span(pm?.data?.attributes?.ohlcv_list));
  console.log('  pool hour:  ', span(ph?.data?.attributes?.ohlcv_list));
  console.log('  token minute:', span(tm?.data?.attributes?.ohlcv_list));

  const pt = (await cg('prices', '/onchain/networks/{network}/pools/{pool}/trades', 'p_mu_pool_trades', () =>
    client.onchain.networks.pools.trades.get(MU.meteoraPool, { network: NETWORK } as any),
  )) as any;
  const tt = (await cg('prices', '/onchain/networks/{network}/tokens/{mint}/trades', 'p_mu_token_trades', () =>
    client.onchain.networks.tokens.trades.get(MU.mint, { network: NETWORK, trading_period: '1d' } as any),
  )) as any;
  console.log(`  pool trades: ${pt?.data?.length ?? 0}; token trades(1d): ${tt?.data?.length ?? 0} next_cursor=${!!tt?.meta?.next_cursor}`);
}

// ---------- 5. Meteora LP ----------
async function checkMeteora() {
  console.log('\n[5] Meteora DLMM');
  const pool = await meteora('meteora', `/pools/${MU.meteoraPool}`, 'm_mu_pool');
  console.log('  MU pool keys:', pool ? Object.keys(pool).slice(0, 30).join(',') : 'n/a');
  const search = await meteora('meteora', `/pools?query=${MU.mint}&page_size=20`, 'm_pools_search_mu');
  console.log('  pools matching MU mint:', search?.data?.length ?? search?.length ?? 'n/a');

  const wallets = seedWallets.slice(0, 15);
  let withOpen = 0;
  for (const w of wallets) {
    const open = await meteora('meteora', `/portfolio/open?user=${w.address}`, `m_open_${w.address.slice(0, 6)}`);
    const n = Array.isArray(open?.data) ? open.data.length : Array.isArray(open?.pools) ? open.pools.length : Array.isArray(open) ? open.length : 0;
    if (n > 0) withOpen++;
  }
  console.log(`  seed wallets with open DLMM positions: ${withOpen}/${wallets.length}`);
  if (wallets[0]) await meteora('meteora', `/positions/${MU.meteoraPool}/pnl?user=${wallets[0].address}`, 'm_pos_pnl_sample');

  if (hasPro) {
    const le = (await cg('meteora', '/onchain/networks/{network}/pools/{pool}/liquidity_events', 'm_cg_liquidity_events_mu', () =>
      client.onchain.networks.pools.liquidityEvents.get(MU.meteoraPool, { network: NETWORK, per_page: 50 }),
    )) as any;
    console.log(`  CG liquidity_events on MU DLMM pool: ${le ? `${le.data?.length} events, tx_from_address present=${!!le.data?.[0]?.attributes?.tx_from_address}` : 'failed (see summary)'}`);
  }
}

// ---------- main ----------
(async () => {
  console.log(`mode: ${hasPro ? 'pro (Analyst)' : 'KEYLESS — Analyst-only checks will be skipped'}; gap ${GAP_MS}ms`);
  const t0 = Date.now();
  if (run('universe')) await checkUniverse();
  if (run('seeds')) await checkSeeds();
  if (run('wallets')) await checkWallets();
  if (run('prices')) await checkPrices();
  if (run('meteora')) await checkMeteora();
  save('_summary', { mode: hasPro ? 'pro' : 'keyless', ran_at: new Date().toISOString(), calls, seconds: Math.round((Date.now() - t0) / 1000), results });
  const failed = results.filter((r) => !r.ok);
  console.log(`\ndone: ${calls} calls in ${Math.round((Date.now() - t0) / 1000)}s; ${failed.length} failed`);
})();
