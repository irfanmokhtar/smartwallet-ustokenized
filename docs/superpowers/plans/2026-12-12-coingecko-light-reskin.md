# CoinGecko Light Reskin + "Tail or Fade" Rename Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reskin the dashboard toward the CoinGecko brand kit (palette, Inter + JetBrains Mono, logo attribution) and rename it "Tail or Fade".

**Architecture:** Pages already use semantic Tailwind tokens from `@theme` in `app/globals.css`, so the palette swap is mostly token values. A pure `contrastRatio` helper plus a test that parses `globals.css` guards readability. Header/nav/attribution get small component changes.

**Tech Stack:** Next.js 16, Tailwind v4 (`@theme`), `next/font/google`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-coingecko-light-reskin-design.md`

## Global Constraints
- Token values exactly as in the spec table (paper #F5F7F4, card #FFFFFF, ink #0D1217, mute #59636B, rule #E1E6E0, engrave #19412D, gecko #4BCC00, gecko-soft #A6EF5F, buy #1A7F45, sell #C0362C, warn #8a5a00).
- `gecko` is chrome only: never text colour on light backgrounds, never on data (bars, PnL, sparklines).
- No "Gecko"/"CoinGecko" in the product name. No endorsement wording ("official", "partner", "endorsed").
- Logos unmodified (no recolour, crop, re-stack); each one links to coingecko.com / geckoterminal.com; text "Data provided by" / "On-chain data provided by" beside it.
- Sentence case everywhere: no `uppercase`, no `tracking-wider`/`0.12em` letter-spacing on labels.
- Every UI number keeps its `Src`/`Calc` source tooltip.
- No commits unless the user asks (repo rule: ask before pushing; harness rule: commit only on request).

## Review Focus
1. Text tokens on both `paper` and `card` must stay ≥4.5:1, including `buy`/`sell`/`warn` used as small text: covered by the Task 1 contrast test.
2. `text-engrave/25`-style opacity uses of old tokens may now be invisible. Grep for `/[0-9]+` modifiers on `engrave` and check them on screen in Task 6.
3. Logo SVGs on mobile: they must not overflow the 375px footer and must not fall below the kit's minimum size. Check at the mobile preset in Task 6.
4. The active nav state must work on nested routes (`/wallet/…` highlights Traders, `/lp/…` highlights LPs): asserted in Task 3 via `navActive` unit test.
5. Sticky first column must not show content bleeding under it: it needs an opaque `card` background. Check in Task 6.

---

### Task 1: Palette tokens + contrast guard

**Files:**
- Create: `lib/contrast.ts`, `lib/contrast.test.ts`
- Modify: `app/globals.css` (`@theme` block; focus ring)

**Interfaces:**
- Produces: `contrastRatio(a: string, b: string): number` (WCAG 2.x relative luminance, hex `#RRGGBB`); `readThemeTokens(css: string): Record<string, string>` (parses `--color-x: #hex;` inside `@theme`).

- [ ] **Step 1: Write the failing tests** in `lib/contrast.test.ts`:
  - `contrastRatio('#000000', '#FFFFFF')` ≈ 21 (toBeCloseTo, 1); `contrastRatio('#4BCC00', '#FFFFFF')` < 3 (documents why gecko is chrome-only).
  - `readThemeTokens` on `app/globals.css` (read with `fs.readFileSync`) returns `paper`, `card`, `ink`, `engrave`, `gecko`.
  - For each fg in `['ink','mute','engrave','buy','sell','warn']` × bg in `['paper','card']`: ratio ≥ 4.5.
- [ ] **Step 2:** `npx vitest run lib/contrast.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `lib/contrast.ts`. Swap the `@theme` colour values to the Global Constraints values and add `--color-gecko` and `--color-gecko-soft`. Change `:focus-visible` outline to `var(--color-gecko)`, with a 2px `ink` offset ring if needed for visibility on white.
- [ ] **Step 4:** `npx vitest run lib/contrast.test.ts`. Expected: PASS. If a pair fails, darken that token minimally and note the new value in the spec table.

### Task 2: Fonts + sentence case

**Files:**
- Modify: `app/layout.tsx` (font imports), `app/globals.css` (`--font-*`, `.eyebrow`, `.tbl th`), `components/bits.tsx:13` (StatusBadge), `app/stock/[ticker]/page.tsx:69,93`, `app/wallet/[address]/page.tsx:165`

- [ ] **Step 1:** In `layout.tsx` replace Bricolage/Instrument/Plex with `Inter({ subsets:['latin'], variable:'--font-inter' })` and `JetBrains_Mono({ subsets:['latin'], variable:'--font-jetbrains', weight:['400','500','600'] })`. In `globals.css`, `--font-display` and `--font-sans` → `var(--font-inter)`; `--font-mono` → `var(--font-jetbrains)`. Add `font-feature-settings: 'tnum'` to `.num` and `.src`.
- [ ] **Step 2:** `.eyebrow` → `600 12px/1.2 var(--font-sans)`, no `text-transform`, no letter-spacing. `.tbl th` → `600 12px/1 var(--font-sans)`, no uppercase, no letter-spacing.
- [ ] **Step 3:** Remove `uppercase tracking-wider` from StatusBadge and the venue chip; trade side cells render `capitalize` ("Buy"/"Sell") instead of `uppercase`. Replace `font-extrabold` with `font-bold` (Inter 700 per the kit).
- [ ] **Step 4:** `npm run typecheck`. Expected: no errors.

### Task 3: Header: name, tail mark, nav, freshness

**Files:**
- Create: `components/TailMark.tsx`, `components/Nav.tsx` (client), `lib/nav.ts`, `lib/nav.test.ts`
- Modify: `app/layout.tsx` (header, metadata), `components/Guilloche.tsx` (no change to the algorithm; colour via className)

**Interfaces:**
- Produces: `navActive(pathname: string, href: string): boolean` in `lib/nav.ts`; `NAV: { href: string; label: string; match: string[] }[]` (Flows `/` + `/stock`; Traders `/wallets` + `/wallet/`; LPs `/lps` + `/lp/`; Method `/method`).

- [ ] **Step 1: Failing test** `lib/nav.test.ts`: `navActive('/', '/')` true; `navActive('/wallets','/')` false; `navActive('/wallet/abc','/wallets')` true; `navActive('/lp/x','/lps')` true; `navActive('/stock/AAPLx','/')` true.
- [ ] **Step 2:** `npx vitest run lib/nav.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `lib/nav.ts`. `components/Nav.tsx` (`'use client'`, `usePathname`) renders the pill nav; the active link gets `bg-gecko-soft text-ink` and `aria-current="page"`.
- [ ] **Step 4:** `TailMark({ className }: { className?: string })`: a 24×24 inline SVG of one curled tail stroke (a spiral path, `stroke="currentColor"`, round caps), `aria-hidden`. It must not look like a gecko or a coin.
- [ ] **Step 5:** Header: `<TailMark className="text-gecko" />` + "Tail <span class='text-engrave'>or</span> Fade". The eyebrow keeps "Proven wallets · tokenized US stocks · Solana". Guilloché className → `text-gecko/20`. Move the "Data as of …" line into a small pill (`rounded-full border border-rule bg-card px-3 py-1 text-xs`) at the header's right, above the nav; the footer keeps its own line. Metadata title → `Tail or Fade: proven wallets in tokenized US stocks on Solana`.
- [ ] **Step 6:** `npx vitest run lib/nav.test.ts && npm run typecheck`. Expected: PASS, no errors.

### Task 4: Official logo attribution

**Files:**
- Create: `public/brand/coingecko.svg`, `public/brand/geckoterminal.svg` (plus `-dark` variants if the zip has them)
- Modify: `components/bits.tsx` (`Sources`), `app/layout.tsx` (footer)

- [ ] **Step 1:** Download the zip (approved) into a fresh empty dir `$SCRATCH/brand-zip/`, with `curl -fL -o` on the brand-kit URL. Unzip there and `ls -R`. If the token link has expired, re-read https://brand.coingecko.com/resources/brand-kit for the current link. If that also fails, stop and report: text-only attribution stays.
- [ ] **Step 2:** Pick the horizontal **combination mark** for light backgrounds (full colour) for both brands. Copy them unmodified to `public/brand/`, then `cat` each SVG to confirm it is plain SVG (no `<script>`, no external refs).
- [ ] **Step 3:** In the footer, replace the "Powered by CoinGecko API" sentence with a row: "Data provided by" + `<a href="https://www.coingecko.com"><img src="/brand/coingecko.svg" alt="CoinGecko" height=20></a>` and "On-chain data provided by" + the GeckoTerminal logo linked to `https://www.geckoterminal.com`. Keep the Meteora/Jupiter text credit.
- [ ] **Step 4:** In `Sources`, for `cg`/`onchain`, prefix the existing text credit with the matching logo at `h-4` inside the same link. The text wording stays as is (it already matches the guide).
- [ ] **Step 5:** `npm run typecheck`. Expected: no errors.

### Task 5: Flows headline numbers + sticky first column

**Files:**
- Modify: `app/page.tsx`, `app/globals.css` (`.tbl` sticky rule)

- [ ] **Step 1:** In `app/page.tsx`, add a `<dl>` row of 4 tiles between the hero and the flows table, using only values already computed on the page: proven wallets (`proven.length` of `wallets.length`), leaders made (`fs.leaderAvgPct`), followers made (`fs.followerAvgPct`), cost of being late (`fs.costGapAvgPct`). Each tile is wrapped in `Calc` with the same `how` text used in the existing follow panel. When `fs` is null, render `n/a` + reason. Tiles: `panel p-4`; value `num text-2xl`; buy/sell colour by sign.
- [ ] **Step 2:** Add `.tbl-sticky td:first-child, .tbl-sticky th:first-child { position: sticky; left: 0; background: var(--color-card); z-index: 1 }` and apply `tbl-sticky` to the wide tables on `/`, `/wallets` and `/lps`.
- [ ] **Step 3:** `npm run typecheck && npm test`. Expected: all pass.

### Task 6: Rename in docs + visual verification

**Files:**
- Modify: `README.md`, `docs/demo-script.md`, `docs/progress.md` (one line: reskin + rename done)

- [ ] **Step 1:** Replace "Follow or Fade" → "Tail or Fade" in README and the demo script. Add one README line explaining the name (tailing = copying, fading = opposite side; Long Tail).
- [ ] **Step 2:** `grep -rn "Follow or Fade\|Bricolage\|Plex\|uppercase" app components README.md docs/demo-script.md`. Expected: no hits, except deliberate ones.
- [ ] **Step 3:** `preview_start {name:"web"}`. Screenshot `/`, `/wallets`, `/lps`, `/method`, one `/stock/…`, one `/wallet/…` at desktop and mobile. Check Review Focus items 2, 3 and 5, plus the console for errors.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: all pass. Run the secrets check from CLAUDE.md on the diff before offering a commit.
