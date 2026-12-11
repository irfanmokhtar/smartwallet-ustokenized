# Progress

Working deadline: **15 Dec 2026** (listing gives no cut-off). Analyst form closes **12 Dec 2026 23:59 UTC**.

## Done
- 2026-12-11 — Listing read: requirements confirmed, no submission deadline stated; winners by 22 Dec.
- 2026-12-11 — Phase 0: prereqs OK; CoinGecko skill already installed; `coingecko` + `coingecko-docs` MCP added at project scope (pending `/mcp` approval); repo scaffolded.

- 2026-12-11 — Phase 1 (partial, keyless): `scripts/spike.ts` written. Universe, wrapper mapping (`/rwas/{id}?tokens=true`) and Meteora DLMM pool/search confirmed working. 23 calls, 0 failures.

## Next
- Blocked on Analyst key in `.env.local` → run `npm run spike` (full) for top_traders, top_holders, wallet PnL/balances/trades/transfers, OHLCV, liquidity_events, Meteora open positions.
- Then `docs/spike-report.md` → go/no-go.

## Early findings to carry into Phase 2
- Universe via `/rwas/issuers/{id}` (backpack-securities-ecosystem, xstocks-ecosystem, ondo-tokenized-assets) gives Solana mints directly; no per-coin `/coins/{id}` needed.
- `/rwas/list` has `asset_type` (stock 1585 / etf 316 / commodity 12) → filter the universe to stocks + ETFs, drop commodities.
- `/coins/markets` `total_volume` is all-venue, not Solana-only. Rank the universe by Solana onchain volume instead (check `/onchain/networks/solana/tokens/multi`).
- `liquidity_events` docs: Solana support only for PumpSwap and Meteora DAMM v2, not DLMM. Expect 400 on DLMM pools.
- Meteora has cross-wrapper pools (e.g. MU-MUon) → arbitrage signal for the bot filter.

## Cut / changed scope
- (none yet)
