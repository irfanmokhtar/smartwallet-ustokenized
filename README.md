# Smart-money tracker for tokenized US stocks on Solana

> Where are the consistently profitable wallets in tokenized US stocks (Backpack Securities, xStocks, Ondo) positioned, and is following them worth it after delay and slippage?

Entry for the CoinGecko × Superteam Earn "Long Tail" hackathon, Trading & Financial Markets track.

_Work in progress. Live link, screenshots and the full method section are added in Phase 4._

## Setup

```bash
npm i
cp .env.example .env.local   # then put your CoinGecko Pro/Analyst key in .env.local
npm run snapshot             # builds data/snapshot/latest.json (~10 min)
npm run dev                  # http://localhost:3000
npm test                     # engine unit tests
```

The repo ships a committed snapshot, so `npm run dev` works without running `npm run snapshot` first. Live wallet refresh still needs the key.

## Method (summary)

- **Matched PnL, not leaderboard PnL.** CoinGecko's `realized_pnl_usd` counts tokens that arrived by transfer (mint, CEX withdrawal, bridge) at zero cost. We recompute PnL on matched DEX volume: `min(bought, sold) × (avg sell − avg buy)`. We show both numbers.
- **Bot / market-maker filter.** All thresholds are in [`config/filters.ts`](config/filters.ts).
- **Follow-cost.** A follower's entry price at +5, +30 and +60 minutes comes from CoinGecko token minute OHLCV. Slippage uses a constant-product estimate.

## Data attribution

Market and onchain data by [CoinGecko](https://www.coingecko.com/en/api).

## Future work

- Perps (Phoenix, Jupiter Perps)
- Raydium and Orca LP positions
- Alerts
