# Tail or Fade (tail-or-fade)

Hackathon entry: CoinGecko × Superteam Earn "Long Tail", Trading & Financial Markets track.
Build window 1–15 Dec 2026. Working deadline: **15 Dec 2026** (listing states none). Winners announced by 22 Dec 2026.

## Product

A web app that answers one question for Solana traders of tokenized US stocks: **where are the consistently profitable wallets positioned, and is following them worth it after costs?**

1. Find wallets actually profitable on tokenized stocks (Backpack Securities, xStocks, Ondo on Solana), filtering out bots and market makers.
2. Show what those wallets hold, buy, sell and LP (Meteora DLMM).
3. Aggregate their net flows per underlying stock.
4. Show honestly what a follower would have earned or lost after delay and slippage.

User can follow a move with a Jupiter swap signed in their own wallet, behind price and slippage guards. Perps out of scope (README "Future work").

Track lens: **are the numbers right, and is the risk visible?** Favour correct, sourced numbers and visible risk over flashy claims.

## Ground rules

1. **Secrets**
   - API keys live only in `.env.local` (git-ignored). Never ask the user to paste a key in chat.
   - Never `echo`, `cat`, log or print a key. Check existence with `[ -n "$VAR" ]` only.
   - Keys used server-side only (route handlers, scripts). Never in client bundles; never `NEXT_PUBLIC_` a key.
   - Before every commit: `git check-ignore .env.local` and grep staged diff for `CG-` and `x-cg-pro-api-key`.
2. **Verify, don't guess**
   - Check every CoinGecko path/param/field against `https://docs.coingecko.com/reference/{operationId}.md` (or the Docs MCP) before coding.
   - Check every Meteora endpoint against `https://dlmm.datapi.meteora.ag/swagger-ui/` (spec: `/api-docs/openapi.json`).
   - Print a real sample response (key hidden) before writing types.
3. **No fabricated numbers**
   - Every UI figure comes from an API response or a calculation on one, and shows its source (tooltip / link).
   - Missing data → "n/a" + reason. Never a placeholder that looks real.
4. **Privacy:** wallet addresses and CoinGecko's own labels only. Never link a wallet to a real person.
5. **Ask before:** global installs beyond the plan, deleting files, pushing, deploying, anything that costs money.
6. **Time-box:** if a task overruns its budget, stop and tell the user.

## CoinGecko SDK rules

- Official SDK only: `@coingecko/coingecko-typescript`. No raw fetch/axios to CoinGecko.
- Keys from env: `COINGECKO_PRO_API_KEY`, `COINGECKO_ENVIRONMENT=pro`.
- One reused client instance (`lib/coingecko.ts`), built-in `maxRetries`; no manual retry loops.
- Errors: `instanceof Coingecko.RateLimitError | NotFoundError | APIError`; no bare catch.
- Method names are not always predictable — verify against the endpoint page's "SDK Examples" or `https://docs.coingecko.com/docs/sdk-typescript-methods.md`.
- Analyst plan: 500 RPM, 500k calls. Throttle well below. Don't share the key, resell data, or work around limits.
- Attribution per https://brand.coingecko.com/resources/attribution-guide wherever data is shown.

## Architecture

- Pure, unit-tested calculation functions (filters, scoring, flows, follow-cost) — no I/O inside.
- Server-only keys. Snapshot (`data/snapshot/latest.json`, committed) + live per-wallet refresh via cached route handlers.
- Every stored number carries `{source_endpoint, fetched_at}`.
- Thresholds in `config/filters.ts`, documented in README.

## Docs

- Data spike findings: `docs/spike-report.md`
- Progress / cut scope: `docs/progress.md`
