# Progress

Working deadline: **15 Dec 2026** (listing gives no cut-off). Analyst form closes **12 Dec 2026 23:59 UTC**.

## Done
- 2026-12-11 — Listing read: requirements confirmed, no submission deadline stated; winners by 22 Dec.
- 2026-12-11 — Phase 0: prereqs OK; CoinGecko skill already installed; `coingecko` + `coingecko-docs` MCP added at project scope (pending `/mcp` approval); repo scaffolded.

- 2026-12-11 — Phase 1 (partial, keyless): `scripts/spike.ts` written. Universe, wrapper mapping (`/rwas/{id}?tokens=true`) and Meteora DLMM pool/search confirmed working. 23 calls, 0 failures.

- 2026-12-11 — Phase 1 full run (Analyst key): 106 calls, 1 expected failure. Report in `docs/spike-report.md`. Recommendation: **GO** with reframe (matched PnL vs CoinGecko realized PnL) and scope cuts.

- 2026-12-11 — User approved GO + cuts + 5 CoinGecko additions (transfers as evidence, CoinGecko reference price, all trader sorts + holders, `/rwas/{id}` tokenized market header, endpoint attribution everywhere).
- 2026-12-11 — Phase 2: Next.js 16 + Tailwind 4 + Vitest scaffolded. Engine (`lib/engine/*`) built test-first: 69 tests green. `scripts/build-snapshot.ts` and `/api/wallet/[address]` written; typecheck clean.

- 2026-12-11 — Snapshot built (35 min, 2,711 CoinGecko + 441 Meteora + 20 RPC calls, 0 errors, 7.7 MB). 21 underlyings / 58 wrappers; 1,200 of 2,490 seed wallets scored: 45 qualified, 210 unproven, 225 unprofitable, 916 flagged. Reported realized (CoinGecko) $454M vs matched $6.4M across scored wallets. Follow @30 min: median hit-rate 50%, followers −1.74% vs leaders −1.53% avg.
- Fixed during review: LP stance compared SOL-quoted ranges to USD price (now same-unit + USD conversion); slippage sized on one pool (now total reserve); duplicate/wrapper-pair LP pools.

## Next
- Phase 3: UI pages + Jupiter follow action with guard.

## Open questions
- Qualified includes wallets with tiny matched PnL (min ≈ $0). Option: add a minimum matched PnL (e.g. $100) to `config/filters.ts`.
- Only 1,200 of 2,490 seed wallets scored (call/time budget). Documented as a limitation.

## Early findings to carry into Phase 2
- Universe via `/rwas/issuers/{id}` (backpack-securities-ecosystem, xstocks-ecosystem, ondo-tokenized-assets) gives Solana mints directly; no per-coin `/coins/{id}` needed.
- `/rwas/list` has `asset_type` (stock 1585 / etf 316 / commodity 12) → filter the universe to stocks + ETFs, drop commodities.
- `/coins/markets` `total_volume` is all-venue, not Solana-only. Rank the universe by Solana onchain volume instead (check `/onchain/networks/solana/tokens/multi`).
- `liquidity_events` docs: Solana support only for PumpSwap and Meteora DAMM v2, not DLMM. Expect 400 on DLMM pools.
- Meteora has cross-wrapper pools (e.g. MU-MUon) → arbitrage signal for the bot filter.

## Cut / changed scope (approved 2026-12-11)
- Skill score on our matched PnL, not CoinGecko realized PnL (which counts transferred-in tokens at zero cost). Show both.
- CoinGecko `liquidity_events` dropped for LP (no DLMM support) → Solana RPC getProgramAccounts + Meteora position PnL.
- Universe ranked by Solana onchain volume; commodities dropped.
- No CoinGecko MM labels exist → behavioural filter only.
- Follow-cost limited to qualified trades in last 7 days.
