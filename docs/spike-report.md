# Phase 1 data spike report

Run: 2026-12-11, `npm run spike` (Analyst key, pro env). 106 CoinGecko + Meteora calls in 161 s, 1 expected failure.
Plus manual probes: Solana RPC `getProgramAccounts`, Meteora position PnL for LP owners.
Raw responses: `data/spike/*.json` (git-ignored). Script: `scripts/spike.ts`.

## Verdict: **GO**, with a reframe and scope cuts below

All the data exists. The catch is that CoinGecko's PnL figures do not mean what a leaderboard implies for tokenized stocks — and that turns into the product's strongest "numbers are right, risk is visible" story.

## Endpoint table

| # | Endpoint | Works on Solana tokenized stocks? | Key fields | Notes |
|---|---|---|---|---|
| 1 | `/rwas/issuers/list` → `/rwas/issuers/{id}` | **Yes** | `tokens[].id, symbol, name, platforms.solana` | Issuers `backpack-securities-ecosystem`, `xstocks-ecosystem`, `ondo-tokenized-assets`. 1,410 tokens with a Solana mint. Replaces per-coin `/coins/{id}` lookups. |
| 1 | `/rwas/list` | **Yes** | `id, symbol, name, asset_type` | 1,913 RWAs: stock 1,585 / etf 316 / commodity 12. Use to drop commodities. |
| 1 | `/rwas/{id}?tokens=true` | **Yes** | `tokens[].issuer_details.id, platforms.solana` | Authoritative wrapper mapping. MU → `mu` (Backpack), `mux` (xStocks), `muon` (Ondo) on Solana. |
| 1 | `/coins/categories/list`, `/coins/markets?category=` | **Yes** | `total_volume, current_price` | Categories found: `xstocks-ecosystem` 131, `backpack-securities-ecosystem` 69, `ondo-tokenized-assets` 469, `tokenized-stock` 750. **`total_volume` is all venues (CEX+all chains), not Solana.** |
| 1 | `/coins/{id}` → `platforms.solana` | Yes | `platforms.solana` | Only needed for category-only coins (9 of 40 had a Solana mint). |
| 2 | `/onchain/networks/solana/tokens/{mint}/top_traders` | **Yes** (Beta) | `address, realized_pnl_usd, average_buy/sell_price_usd, total_buy/sell_count, total_buy/sell_token_amount, total_buy/sell_usd` all 50/50 | `unrealized_pnl_usd`, `token_balance` mostly null. `label/name/type` **0/202** even with `include_address_label=true`. No timestamps. `fxion` returned only 2 traders. Sorts: `realized_pnl_usd_desc`, `unrealized_pnl_usd_desc`, `total_buy_usd_desc`, `total_sell_usd_desc`, `token_balance_desc`. |
| 2 | `/onchain/networks/solana/tokens/{mint}/top_holders` | **Partly** (Beta) | `rank, address, amount, percentage, value, last_updated_at`; PnL fields 5–25 of 40 | Max 40 on Solana. Only label seen: `LP` (pool vaults) — useful to exclude, useless for MM detection. |
| 3 | `/onchain/wallets/{address}/pnl?networks=solana` | **Yes** | `total_realized_pnl_usd`, per-token `token_stats[]` with same fields as top_traders | Stock tokens appear (5–15 per wallet). **Same zero-cost-basis issue** (below). |
| 3 | `/onchain/wallets/{address}/balances?networks=solana` | **Yes** | `balance, price_usd, value_usd, coingecko_coin_id` | Stock tokens priced, e.g. NVDAx, AAPLx with `coingecko_coin_id`. |
| 3 | `/onchain/networks/solana/wallets/{address}/trades` | **Yes** | `block_timestamp, kind, pool_address, pool_dex, from/to_token_address/amount, price_*_in_usd, volume_in_usd, is_anomalous` | Default 7 days; `from`/`to` window ≤30 days; `token` filter; cursor paging, 300/page. A bot wallet filled 300 trades in ~13 h. Two of three top-PnL wallets had **0 trades in 7 d/30 d**. |
| 3 | `/onchain/networks/solana/wallets/{address}/transfers` | **Yes** | `direction, token_address, amount, from/to_address, block_timestamp` | Docs say native SOL unsupported, but SOL transfers were returned. Key for detecting tokens arriving without a buy. |
| 4 | `/onchain/networks/solana/tokens/{mint}/pools` | **Yes** | `name, reserve_in_usd, dex` | MU pools: Meteora $3.48M, ZeroFi $220k, Raydium CLMM $94k, … |
| 4 | `/onchain/.../pools/{pool}/ohlcv/{minute,hour}` | **Yes** | `[ts,o,h,l,c,v]` | Minute: 1,000 contiguous candles ≈ 2.3 days per call (median gap 60 s). Hour: 1,000 ≈ 7 weeks. Page with `before_timestamp`. |
| 4 | `/onchain/.../tokens/{mint}/ohlcv/minute` | **Yes** | same | Aggregated across pools — better reference price for follow-cost. |
| 4 | `/onchain/.../pools/{pool}/trades`, `/tokens/{mint}/trades` | **Yes** | same as wallet trades + `tx_from_address` | 300/page, cursor. Can price "entered N min after the leader". |
| 5 | `/onchain/.../pools/{pool}/liquidity_events` | **No** (400) | — | "Liquidity events are not tracked for this network or DEX." Solana support is PumpSwap + Meteora **DAMM v2** only, not DLMM. |
| 5 | Meteora `GET /pools/{address}`, `/pools?query=` | **Yes** | `tvl, current_price, pool_config.bin_step, volume, fees` | MU-USDC: TVL $3.48M, bin step 20. 24 pools match the MU mint, incl. cross-wrapper `MU-MUon`. |
| 5 | Meteora `GET /portfolio/open?user=` | Yes, but **0/15 seed traders LP** | `pools[], totalPositions` | Top traders are not LPs; can't find LPs from trader seeds. |
| 5 | Solana RPC `getProgramAccounts` (DLMM program, memcmp `lb_pair` @8, owner @40) | **Yes** | position owner | Public mainnet RPC, 2.9 s: MU-USDC has **42 positions / 35 owners**. Verified by Meteora returning positions for those owners. |
| 5 | Meteora `GET /positions/{pool}/pnl?user=&status=open` | **Yes** | `minPrice, maxPrice, lowerBinId, upperBinId, poolActivePrice, isOutOfRange, pnlUsd, pnlPctChange, allTimeDeposits/Withdrawals/Fees, createdAt` | Exactly what the LP range-vs-price chart needs. |

## Finding 1 — CoinGecko realized PnL counts transferred-in tokens at zero cost

Evidence (`data/spike/s_top_traders_*.json`, `w_pnl_*.json`):

- MU #1 trader: 0 buys, 3,627 sells, `realized_pnl_usd` = `total_sell_usd` = $2,930,040 exactly.
- MU #2: bought 2,571, sold 5,764; avg buy $944 > avg sell $821, yet realized **+$2.30M**. On matched volume: **−$317k**.
- Across all 202 top-trader rows: 182 sold >1.1× what they bought on DEX; 27 never bought. **Reported realized sum +$98.0M vs matched-volume sum −$1.5M.**
- Wallet PnL endpoint, same pattern: `6ug4s5` SPYx reported +$16.8M, matched −$145k.

Interpretation: tokenized stocks arrive on Solana via mint/CEX withdrawal/bridge, not DEX buys. Those wallets are inventory/arbitrage desks. CoinGecko's figure is consistent with "sells of tokens with no recorded buy have zero cost basis" — correct for its definition, misleading as "skill".

**Consequence for the product:** the skill score uses our own **matched PnL** = `min(buy_amt, sell_amt) × (avg_sell − avg_buy)` plus a **cost-basis coverage** ratio `buy_amt / sell_amt`. The UI shows CoinGecko's reported figure next to ours, with the reason they differ. This is the headline honesty feature.

Caveat to document: matched PnL uses lifetime averages, ignores timing and inventory carried in/out — it is an estimate, labelled as such.

## Finding 2 — real "smart money" set will be small

Of 202 seed rows, only 22 have balanced flow (sell/buy 0.67–1.5) and positive matched PnL — and most of those show 10k–145k trades (bot/MM). After a trades-per-day filter the qualified set may be a handful of wallets per stock, many stocks with none. That is fine for the track lens ("unproven", "no qualified wallets" are honest states) but the demo needs at least 2–3 stocks with qualified wallets. Mitigations: widen seeds (all 5 sorts + holders, top 25 tokens), and treat DLMM LPs as a second cohort.

## Finding 3 — LP discovery must go via Solana RPC, not CoinGecko

`liquidity_events` doesn't cover DLMM. Meteora's data API has no pool→positions listing. RPC `getProgramAccounts` with a `lb_pair` memcmp works on the public endpoint and is a solid "meaningful Solana integration" point. Run it in the snapshot script only (public RPC limits); configurable RPC URL.

## Recommended scope cuts / changes

1. **Skill = matched PnL**, not CoinGecko's realized PnL. Show both. (Changes Phase 2 scoring.)
2. **Drop CoinGecko `liquidity_events`** for LP. Use RPC + Meteora. README says why.
3. **Universe ranked by Solana onchain volume** (`/onchain/networks/solana/tokens/multi/{mints}` `volume_usd.h24`), not `/coins/markets` all-venue volume. Keep stocks + ETFs, drop commodities via `/rwas/list.asset_type`.
4. **No CoinGecko MM labels** exist (`label` null on all traders). Bot/MM filter is purely behavioural; "known MM label" rule becomes "excluded: `LP`-labelled holders (pool vaults)".
5. **Active span / trades-per-day** from wallet trades, last ≤90 days (3 × 30-day windows, capped pages). Only fetch for wallets that pass the cheap pre-filter (cost-basis coverage, trade counts) to save calls.
6. **Follow-cost limited to qualified trades in the last 7 days**, priced from token minute OHLCV (`before_timestamp` paging).
7. LP cohort limited to the top 1–2 DLMM pools per stock in the MVP universe.

## Call budget (per snapshot, estimate)

Universe ~10 · seeds 25 tokens × (3 trader sorts + holders) ≈ 100 · wallet PnL ~300 · wallet trades ~60 wallets × ≤3 pages ≈ 180 · OHLCV/trades for follow-cost ~100 → **~700 calls**, ~4 min at 200 RPM. Well within 500 RPM / 500k.

## Fixtures confirmed

- MU Backpack: `micron-technology-backpack-securities`, mint `MUxEsUKSMACyw5fZf68wxf5FLnZVhtU9CwH8uNNGay1`.
- MU-USDC Meteora DLMM: `13MEx6gjRadJNUdmToaGSzgeWHLH7FzScUQS9Mc5nYF5` (TVL $3.48M at run time).
- DLMM program: `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`; position layout: `lb_pair` at byte 8, `owner` at byte 40.
