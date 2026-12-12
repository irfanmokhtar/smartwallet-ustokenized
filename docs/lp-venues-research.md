# Non-Meteora LP venues for tokenized stocks on Solana

Research date: 2026-12-12. Question: which other Solana pools hold tokenized-stock liquidity, and do they have a public API we can use for LP data (positions, ranges, PnL)?

## 1. Where the liquidity is

Source: CoinGecko `/onchain/networks/solana/tokens/{mint}/pools` (page 1 = top 20 pools per mint), all 56 wrapper mints in the snapshot universe, pools de-duplicated. Fetched 2026-12-11T23:26:57Z. Page 1 only, so these totals are a lower bound.

| DEX (CoinGecko id) | Pools | TVL (USD) | 24h vol (USD) | Third-party LPs? |
|---|---:|---:|---:|---|
| `raydium-clmm` | 109 | 28.98M | 20.65M | Yes (concentrated, NFT positions) |
| `meteora` (DLMM), already covered | 79 | 10.99M | 17.83M | Yes |
| `orca` (Whirlpools) | 88 | 6.86M | 9.08M | Yes (concentrated, NFT positions) |
| `byreal` (Bybit, CLMM) | 17 | 1.79M | 1.55M | Yes |
| `raydium-launchlab` | 51 | 1.72M | 0.02M | Bonding curve, not LP |
| `zerofi` | 7 | 1.61M | 6.24M | No: prop AMM, the operator supplies the liquidity |
| `raydium` (AMM v4 / CPMM) | 32 | 1.04M | 0.77M | Yes (fungible LP tokens) |
| `pumpswap` | 36 | 0.75M | 0.87M | Yes (fungible LP tokens) |
| `pump-fun` | 141 | 0.42M | 1.27M | Bonding curve, not LP |
| `stonkfun` | 41 | 0.35M | 0.01M | Launchpad |
| `hadron` | 11 | 0.13M | 0.22M | Not checked |
| `meteora-damm-v2`, `pancakeswap-v3-solana`, `meteora-dbc`, `meteora-dlmm-pro`, `fluxbeam`, `manifest` | — | < 0.05M each | — | Too small to matter |

**Key finding:** Raydium CLMM holds about 2.6× Meteora's stock TVL. It is the top pool for most xStocks pairs (NVDAx, QQQx, CRCLx, TSLAx, SPYx, SPCXx, GOOGLx, METAx) and for Backpack SPCX. Covering Meteora alone misses most of the LP activity. Orca is the next venue, with about 0.6× Meteora's TVL.

## 2. Public APIs by venue

### Raydium: public, no key needed. Pool data yes, wallet LP positions no.

Docs: https://docs.raydium.io/api-reference/api-v3/overview (index: https://docs.raydium.io/llms.txt). Base URL `https://api-v3.raydium.io`; the spec sets `security: []`, so no key is needed.

Probed live on SPCX/USDC CLMM `FjuBy7jjf9DXj9d3R7cHpvcnoFW2iQxf7F7P3vqx4Jza`:

| Endpoint | Works | Gives |
|---|---|---|
| `GET /pools/info/mint?mint1=&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=&page=` | Yes | Pool type, programId, mints (with a Raydium "Backpack Securities tokenized equity" tag), price, TVL, volume, fees, APR, reward emissions (RAY incentives run on the SPCX pool) |
| `GET /pools/line/position?id=` | Yes | Liquidity distribution by tick/price (158 points) for the pool, not per wallet. Good for a "where liquidity sits vs price" chart |
| `GET /pools/line/liquidity?id=` | Yes | Daily TVL, 30 days |
| Owner API `owner-v1.raydium.io/position/clmm-lock/{owner}` | Locked CLMM positions only | No route lists a wallet's normal open CLMM positions |
| Owner API `/position/stake/{owner}` | Farm stakes (AMM/CPMM) | — |

The Raydium API has nothing like Meteora's `/positions/{pool}/pnl` and no position history per wallet.

### Orca: public, no key needed. Pool data only.

Docs: https://api.orca.so/docs (Scalar page with an embedded OpenAPI spec). Base URL `https://api.orca.so/v2/solana`.

- `GET /pools/{address}` works (TSLA/USDC `4hZm9mBGP4A8hXM9TB7DnfqfYT7qrXr58q8jYXcXLDo3`): returns `price, tvlUsdc, liquidity, tickCurrentIndex, feeRate, stats, rewards, lockedLiquidityPercent, priceHistory7d`.
- `GET /pools?token=` works for listing pools by mint.
- The spec has **no position or wallet route** (only `lock`, `pools`, `tokens`, `protocol`, lending and discover routes). Orca says to fetch positions through its SDK or RPC.

### Byreal: no usable public API

- `docs.byreal.io` has no public API reference.
- The `@byreal-io/byreal-sdk` npm package points at `api2.byreal.io`. A guessed pools path returned 403.
- TVL is small (1.8M). Skip it.

### CoinGecko `liquidity_events`: not available for these DEXes

`/onchain/networks/solana/pools/{pool}/liquidity_events` returns 400 "Liquidity events are not tracked for this network or DEX" for Raydium CLMM, Orca and Byreal (checked 2026-12-11). This matches the spike finding: on Solana it covers only PumpSwap and Meteora DAMM v2.

### ZeroFi (and other prop AMMs): nothing to follow

The operator supplies all the liquidity, so there are no third-party LP wallets. Trades still show up in CoinGecko wallet and pool trades, which the app already uses.

## 3. On-chain route: works on the public RPC

Neither Raydium nor Orca has a wallet-position API, but both programs can be read with `getProgramAccounts`, the same way the Meteora leaderboard already works. Tested on `api.mainnet-beta.solana.com`:

| Program | Account | Filter | Result |
|---|---|---|---|
| Raydium CLMM `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | `PersonalPositionState` | `dataSize 281`, `memcmp offset 41 = pool_id`; slice offset 9, length 32 = position NFT mint | **527 positions** on SPCX/USDC |
| Orca Whirlpool `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc` | `Position` | `dataSize 216`, `memcmp offset 8 = whirlpool`; slice offset 40, length 32 = position mint | **13 positions** on TSLA/USDC |

Unlike Meteora DLMM, where the owner is stored in the position account, these positions are NFTs, so finding the owner takes one more step:

- `getTokenLargestAccounts(nftMint)` → **429 on the public RPC** (that method is rate-limited per call type).
- `getProgramAccounts(TokenzQdBN…, memcmp offset 0 = nftMint, jsonParsed)` → **works** and returns the holder (amount 1). Raydium position NFTs are Token-2022; older positions and Orca may be on the classic SPL Token program, so check both.

The cost is about one RPC call per position. 527 positions at the script's 400 ms pacing is about 3.5 min per top pool. That is fine for the snapshot script; it should not run on a live request.

The position account holds the tick range, liquidity and fee-growth checkpoints. From those plus the pool's current tick you can compute **current range, in/out of range, and current value**.

**Realized PnL / closed-position history is not available** from any of these APIs. It would mean replaying each position's transactions (`getSignaturesForAddress` plus parsing), which is too costly for the time left. Paid indexers (Helius parsed data, Bitquery, Allium, Mobula DeFi positions) cover this, but they cost money and add a non-CoinGecko data dependency, so they are out of scope without approval.

## 4. Recommendation

1. **Raydium CLMM first**, then Orca. Together they hold about 36M of TVL that we don't cover, against Meteora's 11M.
2. Scope it as **"current LPs" (unscored)**: owner, range, in-range flag, current value, and pool liquidity distribution (`/pools/line/position`). Show the proven-LP score as `n/a: no closed-position history for Raydium/Orca` instead of estimating one. That fits the "no fabricated numbers" rule.
3. Use the Raydium API v3 for pool metadata and charts (public, no key). Use RPC `getProgramAccounts` for positions in the snapshot script only.
4. Skip Byreal (no docs), ZeroFi and other prop AMMs (no LPs), and launchpads (bonding curves).

Estimated effort for step 2 (Raydium CLMM only): about 1 day, covering position decode, tick→price, liquidity→token amounts, owner lookup, snapshot wiring and a UI table, with unit tests for the maths.

## 5. Impact on the current dashboard, and workarounds

### What it affects today

Nothing is wrong or broken: every LP surface already says "Meteora". The problem is **coverage**.

- **Home page "LP above · around · below" column** shows `no DLMM pool` for 7 of 21 stocks (CRCL, GME, RBLX, AMC, MSFT, AAPL, MCD). Most of these do have large LP pools elsewhere; for example CRCLx/USDC on Raydium CLMM holds $2.1M.
- **Stock pages** say "n/a: no Meteora DLMM pool", which a reader can take to mean there are no LPs at all.
- **For stocks whose main pool is Raydium** (NVDA, SPY, TSLA, QQQ, SPCXx), the stance count reflects the smaller Meteora pools only.
- **/lps leaderboard:** "proven LP" means proven on Meteora only.

### Workaround A: range stance needs no history (RPC only)

The above/around/below ladder uses open positions only. Raydium CLMM and Orca positions give `tick_lower` and `tick_upper` directly, and the current tick comes from the pool, so the stance ladder can extend to these venues with no history at all. Owners are found as in section 3.

### Workaround B: LP history from CoinGecko wallet transfers (tested, works)

`/onchain/networks/solana/wallets/{address}/transfers` reports LP deposits and withdrawals with **`from_address` / `to_address` = the pool address** (CoinGecko resolves the pool vault to its pool). I tested this on one Raydium CLMM SPCX/USDC position, cross-checked against the decoded on-chain events:

| On-chain event (RPC) | CoinGecko transfer (same tx) |
|---|---|
| `CreatePersonalPositionEvent`: deposit 500.0 SPCX, 0 USDC | `out 500.0 SPCX → pool`, plus `in 1.0` position NFT |
| `DecreaseLiquidityEvent`: 164.622530 SPCX + 12,158.276062 USDC principal, 1.180672 USDC fee | `in 164.62253 SPCX`, `in 12,159.456734 USDC` (principal + fee) ✓ |
| `DecreaseLiquidityEvent`: 113.999197 SPCX + 1,535.470857 USDC, 0.592003 USDC fee | `in 113.999197 SPCX`, `in 1,536.06286 USDC` ✓ |

Rule to separate LP flows from swaps, since a swap also has the pool as counterparty: within one tx, if every pool-counterparty flow goes the **same direction** (all out = deposit, all in = withdrawal or fee claim), it is an LP flow. A swap always has one leg out and one leg in. Cross-check against `wallets/{address}/trades` tx hashes.

What it gives:
- Per wallet and pool: deposits, withdrawals and fees in token units, with timestamps, **including fully closed positions**, on any DEX (Raydium CLMM, Orca, Byreal, CPMM, Meteora).
- USD at the time of each flow from pool `ohlcv/hour` (already used).
- Realized PnL = withdrawals + fees − deposits once the wallet's net LP balance in the pool returns to about zero. For open positions, add the current value (RPC position state + CLMM maths).

Limits:
- Transfers carry no position id, so a wallet with overlapping positions in one pool can't be split per position by transfers alone. If per-position win rates matter, call `getTransaction` on just those LP tx hashes and decode `DecreaseLiquidityEvent` (verified above: discriminators `sha256("event:<Name>")[:8]`, all fields decode cleanly).
- Fee and principal come combined in transfers. That's fine for PnL, but a fee-only split needs the RPC events.
- LP wallets are still found from currently open positions, the same bias the Meteora leaderboard already discloses.
- Cost is about 3+ CoinGecko calls per wallet (time windows × pages), the same as trader scoring.

**Built-in validation:** run Workaround B on the existing Meteora LPs and compare against Meteora's own `/positions/{pool}/pnl`. If they match, the method is proven before we apply it to Raydium and Orca. That's a strong "are the numbers right" point for the judges.

### Workaround C: pool-level LP economics (Raydium API, cheap)

`/pools/info/mint` returns fees and APR (24h/7d/30d) and reward emissions per pool. Combined with the price path, this answers "was LPing this pool worth it?" at the pool level (fee APR versus impermanent loss over the window) without any wallet data.

### Effort (deadline 15 Dec)

| Option | Effort | Value |
|---|---|---|
| Coverage disclosure: "Meteora = 11M of ~51M stock LP TVL", sharper n/a reasons | 30 min | Fixes the misleading gap now |
| A: Raydium + Orca range stance | 0.5–1 day | Fills the 7 empty stocks |
| B: transfers-based LP PnL, validated on Meteora first | 1–1.5 days | Proven-LP across venues, mostly CoinGecko-sourced |
| C: pool fee APR vs IL | 0.5 day | Pool-level "is LPing worth it" |

## 6. What was built (12 Dec 2026)

We chose workaround C, the most detailed option: full per-position history for Raydium CLMM and Orca from decoded on-chain events.

- **Engine:** `lib/engine/clmm.ts` (pure).
  - Decodes position and pool accounts and the Anchor events: Raydium `CreatePersonalPositionEvent` / `IncreaseLiquidityEvent` / `DecreaseLiquidityEvent`; Orca `PositionOpened` / `LiquidityIncreased` / `LiquidityDecreased`.
  - Event discriminators are checked against sha256 in the tests.
  - Maths: tick → price, and liquidity → token amounts.
  - PnL per position, plus "vs holding".
  - Tests run on real mainnet accounts and transactions (`lib/engine/__fixtures__/`).
- **Snapshot:** `npm run snapshot:clmm`. Fees:
  - Raydium fees come in the decrease event.
  - Orca fee claims emit no event, so the fee is the vault outflow minus principal. If a swap hit the same pool in that transaction, the fee is marked n/a.
- **Closed positions:** CoinGecko `/wallets/{owner}/transfers`, 120 days in 30-day windows, filtered to transfers with the pool as counterparty.
- **USD prices:**
  - Stocks use token hourly OHLCV.
  - Quote tokens use the hourly OHLCV of their highest-volume quote/quote pool. Token-level OHLCV for USDC followed a thin USDC/XLM pool (12 candles).
- **Completeness rule:** the opening deposit was found, and liquidity added minus removed equals the on-chain liquidity. Otherwise PnL is n/a with the reason.
- **Scoring:** one LP score across Meteora, Raydium and Orca (`lib/engine/lpMerge.ts`).
- **Method check:** `npm run validate:lp` runs the same transfer search on Meteora LPs and compares it with Meteora's own per-position accounting. Results are on `/method`.
- **RPC:** works on the public RPC. A Helius free key (`HELIUS_API_KEY`) is about 2× faster and supports every method used, including `getProgramAccounts`.
