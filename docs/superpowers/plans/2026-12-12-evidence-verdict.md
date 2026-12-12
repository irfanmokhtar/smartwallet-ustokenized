# Evidence (tail/fade verdict, luck test, out-of-sample) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every proven wallet a Tail / Fade / Not-enough-evidence verdict, a luck test on its profit, and a days 1–60 vs 61–90 out-of-sample check, all sourced and precomputed in the snapshot.

**Architecture:** The snapshot builder stores each wallet's 90-day FIFO closed lots as compact tuples. Pure functions in `lib/engine/evidence.ts` do the maths; `lib/walletEvidence.ts` assembles per-wallet `evidence` and a snapshot-level `evidence_summary` from stored data (called by the builder and by a no-API recompute script). Server-rendered pages read the stored fields.

**Tech Stack:** Next.js 16 (server components), TypeScript, Vitest, tsx scripts.

**Spec:** `docs/superpowers/specs/2026-12-12-evidence-verdict-design.md`

## Global Constraints

- Thresholds live only in `config/filters.ts` as `EVIDENCE`: `bootstrapDraws: 2000`, `seed: 20261212`, `maxLuckShare: 0.1`, `minFollowTrades: 10`, `verdictDelayMin: 30`, `oosLastDays: 30`, `minLotsPerHalf: 5`.
- Every displayed number is `Sourced` (value, `source_endpoint`, `fetched_at`, `na_reason` when null) or rendered via `Calc` with a `how` string. Missing → "n/a: reason".
- `lib/engine/*` stays pure: no I/O, no `Date.now()`.
- Fade means doing the opposite with a position already held (no shorting); say so wherever "Fade" is explained.
- Old snapshots without `lots` / `evidence` / `evidence_summary` must still render (fields optional).
- No commits during execution: the working tree holds uncommitted reskin changes in the same page files. Commit only when the user asks.

## Review Focus

- Snapshot built before this change (no `lots`, `evidence`, `evidence_summary`) → every page renders, evidence UI hidden or "n/a", no crash. (Task 4 step: render check against the current snapshot before rebuild.)
- Follow trade with `entries['30'] === null` → excluded from n, never counted as 0% return. (Task 1 test `verdict ignores null entries` via `followReturns`.)
- Wallet whose lots sum ≤ 0 → `top_lot_share` n/a with reason, `share_nonpositive` still computed. (Task 1 test.)
- `trade_history_truncated` wallet → OOS n/a "history truncated" and excluded from the population line. (Task 2 test.)
- Same inputs twice → identical bootstrap result (seeded). (Task 1 test.)

---

### Task 1: Evidence maths (pure, tested)

**Files:**
- Modify: `config/filters.ts` (add `EVIDENCE` after `FOLLOW`)
- Create: `lib/engine/evidence.ts`
- Test: `lib/engine/evidence.test.ts`

**Interfaces:**
- Consumes: `followOutcomeAt`, `estimateSlippagePct` from `lib/engine/followCost.ts`.
- Produces:
  - `type LotTuple = [qty: number, buy_ts: number, sell_ts: number, buy_price: number, sell_price: number]` (export from `evidence.ts`; `lib/snapshot-types.ts` re-uses it)
  - `lotPnlUsd(l: LotTuple): number` = qty × (sell − buy)
  - `seededRandom(seed: number): () => number` (mulberry32)
  - `bootstrapShareNonPositive(values: number[], draws: number, seed: number): number | null` — resample `values.length` items with replacement `draws` times; share of resamples whose sum ≤ 0; null if `values` empty.
  - `topShare(values: number[]): number | null` — max value ÷ sum, null if sum ≤ 0.
  - `splitOos(lots: LotTuple[], splitTs: number, minLots: number): { first: { pnl: number; lots: number }; last: { pnl: number; lots: number } } | { na: string }` — split on `sell_ts < splitTs`.
  - `followReturns(trades: { side: 'buy'|'sell'; leader_price: number; entries: Record<string, number|null>; now_price: number; reserve_usd: number|null }[], delayMin: number, sizeUsd: number): { follow: number[]; fade: number[] }` — fade = `followOutcomeAt` with the opposite side, same entry/now/slippage; trades with null entry skipped.
  - `type VerdictLabel = 'tail' | 'fade' | 'insufficient'`
  - `verdict(r: { follow: number[]; fade: number[] }, cfg = EVIDENCE): { label: VerdictLabel; reason: string; n: number; follower_mean_pct: number | null; fade_mean_pct: number | null; luck_share: number | null }`
  - `oosSummary(rows: { first_pnl: number; last_pnl: number }[]): { wallets: number; profitable_first: number; stayed_profitable: number }`

- [ ] **Step 1: Write failing tests** in `lib/engine/evidence.test.ts`:

```ts
const lot = (pnl: number, sell_ts = 100): LotTuple => [1, 0, sell_ts, 10, 10 + pnl];

it('lotPnlUsd', () => expect(lotPnlUsd([2, 0, 1, 10, 12.5])).toBe(5));
it('bootstrap is deterministic for a seed', () => {
  const v = [5, -4, 3, -2, 1, 8, -6];
  expect(bootstrapShareNonPositive(v, 2000, 1)).toBe(bootstrapShareNonPositive(v, 2000, 1));
});
it('bootstrap: all positive → 0, all negative → 1, empty → null', () => {
  expect(bootstrapShareNonPositive([1, 2, 3], 500, 1)).toBe(0);
  expect(bootstrapShareNonPositive([-1, -2], 500, 1)).toBe(1);
  expect(bootstrapShareNonPositive([], 500, 1)).toBeNull();
});
it('bootstrap: one big winner among losers is fragile', () => {
  const v = [100, ...Array(9).fill(-10)];           // sum +10
  expect(bootstrapShareNonPositive(v, 2000, 7)!).toBeGreaterThan(0.3);
});
it('topShare: null when total ≤ 0', () => {
  expect(topShare([5, 5])).toBe(0.5);
  expect(topShare([5, -10])).toBeNull();
});
it('splitOos splits on sell_ts and enforces minLots', () => {
  const lots = [...Array(5).fill(lot(1, 50)), ...Array(5).fill(lot(-2, 150))];
  expect(splitOos(lots, 100, 5)).toEqual({ first: { pnl: 5, lots: 5 }, last: { pnl: -10, lots: 5 } });
  expect(splitOos(lots.slice(0, 7), 100, 5)).toEqual({ na: 'Only 2 closed trades in the later period (minimum 5).' });
});
it('followReturns skips null entries and mirrors fade', () => {
  const t = { side: 'buy' as const, leader_price: 100, now_price: 110, reserve_usd: null };
  const r = followReturns([{ ...t, entries: { '30': 100 } }, { ...t, entries: { '30': null } }], 30, 1000);
  expect(r.follow).toHaveLength(1);
  expect(r.follow[0]).toBeCloseTo(10);
  expect(r.fade[0]).toBeCloseTo(100 / 110 * 100 - 100);
});
it('verdict: tail / fade / insufficient', () => {
  expect(verdict({ follow: Array(12).fill(1), fade: Array(12).fill(-1.2) }).label).toBe('tail');
  expect(verdict({ follow: Array(12).fill(-2), fade: Array(12).fill(1.5) }).label).toBe('fade');
  const thin = verdict({ follow: Array(5).fill(3), fade: Array(5).fill(-3) });
  expect(thin).toMatchObject({ label: 'insufficient', n: 5 });
  expect(thin.reason).toBe('Only 5 followed trades (minimum 10).');
  const noisy = verdict({ follow: [20, -19, 18, -19, 17, -18, 1, -1, 2, -2], fade: [-20, 19, -18, 19, -17, 18, -1, 1, -2, 2] });
  expect(noisy.label).toBe('insufficient');
  expect(noisy.reason).toMatch(/could be luck/);
});
it('oosSummary counts wallets that stayed profitable', () => {
  expect(oosSummary([{ first_pnl: 5, last_pnl: 1 }, { first_pnl: 5, last_pnl: -1 }, { first_pnl: -5, last_pnl: 9 }]))
    .toEqual({ wallets: 3, profitable_first: 2, stayed_profitable: 1 });
});
```

- [ ] **Step 2:** Run `npx vitest run lib/engine/evidence.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Add `EVIDENCE` to `config/filters.ts` (values in Global Constraints, each with a one-line doc comment) and implement `lib/engine/evidence.ts` per Interfaces. Verdict order: n < `minFollowTrades` → insufficient (`Only {n} followed trades (minimum {min}).`); mean follow > 0 and luck ≤ max → tail; mean fade > 0 and luck(fade) ≤ max → fade; else insufficient with reason naming the side that was positive and its luck share (`Followers gained {x}% on average, but the result could be luck: {y}% of re-draws were ≤ 0.`) or `Neither following nor fading gained after costs.` Reasons are full sentences; `luck_share` is the share for the side that was tested (null if neither positive).
- [ ] **Step 4:** Run `npx vitest run lib/engine/evidence.test.ts` → PASS; `npm test` → all green.

### Task 2: Stored lots, wallet evidence, recompute script

**Files:**
- Modify: `lib/snapshot-types.ts` (`WalletEntry.lots?`, `WalletEntry.evidence?`, `Snapshot.evidence_summary?`)
- Create: `lib/walletEvidence.ts`
- Test: `lib/walletEvidence.test.ts`
- Create: `scripts/recompute-evidence.ts`; add `"evidence": "tsx scripts/recompute-evidence.ts"` to `package.json` scripts
- Modify: `scripts/build-snapshot.ts:408` (store lots) and the main block after `buildFollow` (call `applyEvidence(snap)` before writing)

**Interfaces:**
- Consumes: everything Task 1 produces; `Sourced` from `lib/types.ts`.
- Produces:
  - `WalletEntry.lots?: LotTuple[]` — FIFO closed lots, non-wrapper-swap trades, 90-day window, rounded to 8 significant digits for size.
  - `interface WalletEvidence { luck: { share_nonpositive: Sourced; top_lot_share: Sourced; lots: number }; oos: { first_pnl_usd: Sourced; last_pnl_usd: Sourced; first_lots: number; last_lots: number }; verdict: (ReturnType<typeof verdict> & { delay_min: number; source_endpoint: string; fetched_at: string }) | null }`
  - `Snapshot.evidence_summary?: { split_ts: number; source_endpoint: string; fetched_at: string; oos: { wallets: number; profitable_first: number; stayed_profitable: number }; verdicts: Record<VerdictLabel, number> }`
  - `walletEvidence(w: WalletEntry, splitTs: number, fetchedAt: string): WalletEvidence | null` — null when `w.lots` absent. Verdict only for `status === 'qualified'` with `w.follow`; uses `followReturns(w.follow.trades, EVIDENCE.verdictDelayMin, w.follow.default_size_usd)`. OOS n/a reason when `w.metrics?.trade_history_truncated`: `History truncated by the page cap; gaps would bias the split.`
  - `applyEvidence(snap: Snapshot): void` — `splitTs = Date.parse(snap.generated_at)/1000 − EVIDENCE.oosLastDays·86400`; sets every `w.evidence`; `evidence_summary.oos` over non-flagged wallets with both OOS halves; `verdicts` counts over qualified wallets with a verdict.
  - Source strings: lots `computed: fifoLots(/onchain/networks/solana/wallets/{address}/trades (last 90d))`; luck `computed: bootstrapShareNonPositive(lot PnL, {draws} draws, seed {seed})`; verdict `computed: verdict(followReturns(/onchain/networks/solana/tokens/{mint}/ohlcv/minute, {delay} min))`.

- [ ] **Step 1: Write failing tests** in `lib/walletEvidence.test.ts`, with a minimal `WalletEntry` factory (cast the unused fields): 
  - no `lots` → `walletEvidence` returns null;
  - truncated wallet → `oos.first_pnl_usd.value === null` and `na_reason` is the truncation sentence;
  - unprofitable lots (sum < 0) → `luck.top_lot_share.value === null`, `luck.share_nonpositive.value === 1`;
  - unproven wallet with follow → `verdict === null`;
  - `applyEvidence` on a 3-wallet snapshot (qualified tail, flagged, truncated) → `evidence_summary.oos.wallets` excludes flagged and truncated; `verdicts.tail === 1`.
- [ ] **Step 2:** `npx vitest run lib/walletEvidence.test.ts` → FAIL.
- [ ] **Step 3:** Implement types and `lib/walletEvidence.ts`.
- [ ] **Step 4:** In `build-snapshot.ts` keep the `closed` lots from line 408 as `entry.lots` (tuples); after `buildFollow`, call `applyEvidence(snap)` before `JSON.stringify`. Write `scripts/recompute-evidence.ts`: read `data/snapshot/latest.json`; if no wallet has `lots`, print `no lots in snapshot: rebuild with npm run snapshot` and exit 1; else `applyEvidence`, write back, print verdict counts and the OOS line.
- [ ] **Step 5:** `npm test` → green; `npm run typecheck` → clean; `npm run evidence` on the current snapshot → prints the "no lots" message, exit 1.

### Task 3: UI

**Files:**
- Modify: `components/bits.tsx` (add `VerdictBadge`)
- Modify: `app/wallets/page.tsx` (verdict column on the Proven tab)
- Modify: `app/wallet/[address]/page.tsx` (Evidence section, directly before "What following this wallet would have earned")
- Modify: `app/page.tsx` (one evidence line under the headline numbers)

**Interfaces:**
- Consumes: `WalletEvidence`, `Snapshot.evidence_summary`, `VerdictLabel`, `EVIDENCE`.
- Produces: `VerdictBadge({ label, reason }: { label: VerdictLabel; reason: string })` — Tail = buy colours, Fade = sell colours, insufficient = mute, text "Tail" / "Fade" / "Not enough evidence", `title={reason}`, same pill style as `StatusBadge`.

- [ ] **Step 1:** `VerdictBadge` in `components/bits.tsx`.
- [ ] **Step 2:** `/wallets` Proven tab: new `Verdict` column after Score; cell `VerdictBadge` or `—` when `w.evidence?.verdict` absent.
- [ ] **Step 3:** Wallet page Evidence section (only when `w.evidence`): verdict badge + reason + `Calc` for follower and fade mean (`how` = verdict source); "Luck test" line: `Profit ≤ 0 in {share} of {draws} re-draws of its {lots} closed trades; best trade = {top} of profit.` via `Src`; "Out of sample" two figures `Days 1–60` / `Days 61–90` via `Src` (n/a reasons shown). Plain-words caption: `Fade means doing the opposite with a position you already hold; tokenized stocks can't be shorted on spot.`
- [ ] **Step 4:** Home: when `snap.evidence_summary` exists, one line: `{tail} Tail · {fade} Fade · {insufficient} not enough evidence. Of {profitable_first} wallets profitable in days 1–60, {stayed_profitable} stayed profitable in days 61–90.` each count wrapped in `Calc` with the summary source.
- [ ] **Step 5:** With the **current** (pre-rebuild) snapshot: `npm run dev`, open `/`, `/wallets`, one qualified `/wallet/{address}` → render, no evidence UI, no console errors (Review Focus 1). `npm run typecheck` clean.

### Task 4: Method page and README

**Files:**
- Modify: `app/method/page.tsx` (new section `5b. Tail, fade, or not enough evidence` after section 5; one line in Limits)
- Modify: `README.md` (Method `### 7b. Evidence`; fix stale "Future work": remove "Raydium and Orca concentrated-liquidity positions")

- [ ] **Step 1:** Method section reads thresholds from `EVIDENCE` (draws, seed, max luck share, min follow trades, delay, last-days split, min lots per half) and states: the Tail/Fade rules, Fade = opposite with a held position, the luck test in one sentence, the OOS split, and the limit "trades in the same week move together, so re-draws overstate confidence; the 10% bar is strict for that reason".
- [ ] **Step 2:** README mirrors it in ≤ 12 lines; add `npm run evidence` to Setup.
- [ ] **Step 3:** `npm run typecheck` clean; `/method` renders.

### Task 5: Rebuild and verify

- [ ] **Step 1:** `[ -n "$COINGECKO_PRO_API_KEY" ]`-style existence check via `.env.local` only (never print). Back up: `cp data/snapshot/latest.json /private/tmp/.../latest-2026-12-11.json` (scratchpad).
- [ ] **Step 2:** Run in background, in order: `npm run snapshot` (~35 min) → `npm run snapshot:lp` → `npm run snapshot:clmm` (warm `.cache`). Each must end with 0 or tolerated errors (same gate as `.github/workflows/snapshot.yml`).
- [ ] **Step 3:** Sanity: wallets scored ≈ 1,200, qualified count within ±50% of 45, `lots` present on every wallet with `metrics`, `latest.json` size growth < 1.5 MB, `evidence_summary` present. Print verdict counts + OOS line.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run build` → green. Dev server: check `/`, `/wallets`, a Tail/Fade (if any) and an insufficient wallet page, `/method`; screenshot the wallet Evidence section.
- [ ] **Step 5:** Update `docs/progress.md` (Done entry with counts). Ask the user before committing.
