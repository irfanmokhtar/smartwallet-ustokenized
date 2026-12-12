# Demo script (about 3 minutes)

Record at 1280×800. Use the deployed URL (or `npm run dev`). Numbers below are from the committed snapshot of 2026-12-11; read them off the screen, not this page.

## 0:00 – The problem (Flows page, top)
- "Tokenized stocks trade on Solana now, and smart-wallet lists for them look amazing."
- Point at the panel: "CoinGecko reports $454M of realized profit across these wallets. Only $6.4M of it comes from tokens they actually bought on-chain and sold. The rest is mostly tokens transferred in, which count as free."
- Hover the $6.4M to show the source tooltip: "Every number shows where it came from."

## 0:30 – Who's left (Flows page, counts line, then Traders)
- "Of 1,396 wallets checked: 916 flagged as bots, market makers, arbitrage or vaults; 225 unprofitable; 210 too new to judge; 45 proven."
- Open **Traders → Flagged**, show a market maker's plain-words reason ("buys and sells within 2% over 1.7M trades").

## 0:55 – Where they're moving (Flows table)
- "Proven traders bought a net $55.8k of NVDA this week, 8 buyers vs 7 sellers." Point at the bar column and the LP column.

## 1:15 – Stock page (click NVDA)
- Tokenized market header from CoinGecko RWA data.
- Proven-trader trades with Solscan links.
- Scroll to the **LP range ladder**: "Each bar is a Meteora position in USD. Red sits above price: those LPs hold the stock and sell into a rise. Green sits below: they hold USDC and buy a dip. Outlined bars are proven traders or LPs."

## 1:45 – LPs (nav → LPs)
- "LPs are judged separately, on their open and closed Meteora positions. 14 of 376 are proven." Show the top proven LP: realized PnL, fees, win rate.
- Switch to **Unprofitable**, open the biggest MU LP: "It earned $969k in fees and one position made $205k, but across 8 closed positions it lost $909k. One big win isn't a record." 

## 2:05 – Is following worth it? (Flows, verdict panel; then Traders and a trader page)
- Point at **"Is following proven wallets worth it?"**: "We pooled every followed trade of the proven wallets, 30 minutes late, after slippage: followers lost about 1% per trade. Doing the opposite looks positive, but a result that good comes up by chance a third of the time. So the badge says **No edge after costs**, not Fade." Hover a number for its source.
- "One by one, the same test: it counts stocks, not trades, because trades in one stock move together. A wallet with no edge gets a Tail or Fade at most 5% of the time; we checked that with a simulation test." Open **Traders**: verdict column, and "Not enough evidence" rows say what is missing ("3 of 6 stocks").
- "Copying 30 minutes late, after slippage, followers did worse than the leaders. We show that rather than hide it."
- Open a proven trader: score breakdown, reported vs matched per token, follow-cost at 5/30/60 min. Click **Fetch now** for the live CoinGecko refresh.

## 2:35 – The guarded follow (NVDA page, Follow panel)
- Pick NVDAx, Buy, $100, **Check price**: four checks: quote vs CoinGecko price (limit 1.5%), price impact (1%), price age (5 min), data age (warning only).
- "If any check fails, the server never sends the transaction to the wallet." Connect Phantom and show the swap button (approve a small swap only if you mean to).

## 2:55 – Close
- "Tail or Fade: proven wallets, sourced numbers, visible risk. Powered by the CoinGecko API, with LP data from Meteora, Raydium and Orca, and swaps via Jupiter."
