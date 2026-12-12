# Evidence: tail/fade verdict, luck test, out-of-sample check

Date: 2026-12-12. Status: draft for approval. Size: small feature set (about one day), short design.

## Why
Hackathon track lens: *are the numbers right, and is the risk visible?* The app is called **Tail or Fade** but gives no verdict, and "proven" today means "profitable over 90 days" with no test of whether that profit is skill, luck, or a few big trades. These three additions answer the product question directly: *is following this wallet worth it after costs, and is its record consistent?*

## Goals
1. **Verdict per proven wallet**: Tail / Fade / Not enough evidence, from 30-min follow results after costs, with the reason in plain words.
2. **Luck test**: how much of a wallet's profit survives re-drawing its trades at random.
3. **Out-of-sample check**: per wallet, profit on days 1–60 vs days 61–90; plus one population line: of wallets profitable in days 1–60, how many stayed profitable in days 61–90.

## Non-goals
- No change to who counts as "proven" (score and filters unchanged).
- No longer follow window (follow stays at 7 days; extending needs many more minute-OHLCV calls).
- No shorting: on spot, **Fade** means doing the opposite with a position you already hold (sell when they buy, buy back when they sell).

## Anti-goals
- A verdict that looks confident on 3 trades. Thin samples must read "Not enough evidence", with the count.
- Any number without its source tooltip.

## Approaches (picked: A)
- **A. Store closed lots in the snapshot, rebuild once (picked).** Builder saves each wallet's 90-day FIFO closed lots; all three features are pure functions on stored data. Costs one rebuild (~50 min, ~11k CoinGecko calls of 500k/month). Daily CI keeps it fresh.
- B. No rebuild: verdict + luck test from the 7-day follow trades only. Rejected: drops the out-of-sample check and the luck test on traders' own profit, which are the strongest proof of "consistent".

## Data
- `WalletEntry.lots?: [qty, buy_ts, sell_ts, buy_price, sell_price][]` — compact tuples, every wallet whose trades were fetched (~8.7k lots, ~0.4 MB). Source: `computed: fifoLots(/onchain/networks/solana/wallets/{address}/trades (last 90d))`.
- `WalletEntry.evidence?` — precomputed (bootstrap is too slow at render time), every figure `Sourced`:
  - `luck`: `{ draws, share_nonpositive, top_lot_share }` (share of resamples with total lot PnL ≤ 0; share of total profit from the single best lot).
  - `oos`: `{ first_pnl_usd, first_lots, last_pnl_usd, last_lots }` or n/a with reason (truncated history, too few lots in a half).
  - `verdict`: `{ label: 'tail' | 'fade' | 'insufficient', reason, n, follower_mean_pct, fade_mean_pct, luck_share }`.
- `Snapshot.evidence_summary?`: population out-of-sample line + verdict counts.
- `lib/engine/evidence.ts` (pure, tested): `lotPnlUsd`, `bootstrapLuck(values, draws, seed)` (seeded PRNG, deterministic), `splitOos(lots, splitTs)`, `fadeOutcomeAt` (= follow outcome with the opposite side, same costs), `verdict(...)`, `oosSummary(...)`.
- `scripts/recompute-evidence.ts`: re-derives `evidence` + `evidence_summary` from stored lots and follow trades, no API calls (lets thresholds change without a rebuild). Builder calls the same functions.

## Rules (thresholds in `config/filters.ts` → `EVIDENCE`, shown live on /method)
- Bootstrap: 2,000 draws, fixed seed.
- **Tail**: ≥ 10 follow trades at 30 min, mean follower return after costs > 0, and ≤ 10% of resampled means ≤ 0.
- **Fade**: ≥ 10 follow trades, mean fade return after costs > 0, and ≤ 10% of resampled fade means ≤ 0.
- Otherwise **Not enough evidence**, reason names what failed (sample size, sign, or luck share).
- Out-of-sample split: lots by `sell_ts`; first half = days 1–60 of the 90-day window, last = days 61–90. Each half needs ≥ 5 lots, else n/a. Wallets with truncated history: n/a ("history truncated, gaps would bias FIFO"). Population line counts non-flagged wallets only.
- Known limit, stated on /method: trades in the same week move together, so the bootstrap overstates confidence; the 10% bar is deliberately strict.

## Change after review (2026-12-12)
A fresh review simulated no-edge wallets: picking the positive side and testing it with a per-trade bootstrap at 10% gave a Tail or Fade to ~23–29% of them (same-stock trades share one mark, so they are not independent). Verdict now uses an exact sign-flip test on per-stock totals, both sides at 2.5% (`maxPValue`), trades without a liquidity figure are left out, and the thresholds used are stored in `evidence_summary.config`. The trade-level bootstrap stays as a descriptive luck test only. A simulation test pins the no-edge verdict rate at ≤ 5%.

## UI
- `/wallets`: verdict badge column (proven wallets; others "—").
- `/wallet/[address]`: "Evidence" section: verdict + reason; luck test line ("profit ≤ 0 in X% of 2,000 re-draws; best trade = Y% of profit"); days 1–60 vs 61–90 profit.
- `/` (Flows): one line: verdict counts + "of N wallets profitable in days 1–60, M stayed profitable in days 61–90".
- `/method` + README: new section "Evidence" with rules, thresholds, limits.

## Rebuild
`npm run snapshot` → `snapshot:lp` → `snapshot:clmm` (warm local cache), then check counts vs the 11 Dec snapshot. Expected honest outcome: mostly "Not enough evidence", possibly one or two Fades.

## Left to the builder
Badge styling within the current reskin; exact copy; tuple vs object for lots if size turns out negligible.
