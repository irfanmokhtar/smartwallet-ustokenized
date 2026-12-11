import { getSnapshot } from '@/lib/server/snapshot';
import { FILTERS, FOLLOW, GUARD, LP_SCORE, SCORE } from '@/config/filters';
import { fmtDuration, fmtNum, fmtTime } from '@/lib/format';

const ENDPOINTS: [string, string][] = [
  ['/rwas/list, /rwas/issuers/{id}, /rwas/{id}', 'Which tokenized stocks exist, their issuers, and the tokenized market price, cap, volume and 7-day chart'],
  ['/onchain/networks/solana/tokens/multi/{addresses}', 'Solana price, 24h volume and liquidity for every wrapper token'],
  ['/onchain/networks/solana/tokens/{mint}/top_traders', 'Seed wallets, sorted three ways: realized PnL, buy volume, unrealized PnL'],
  ['/onchain/networks/solana/tokens/{mint}/top_holders', 'More seed wallets, plus CoinGecko’s LP labels to exclude pool vaults'],
  ['/onchain/wallets/{address}/pnl', 'Per-token buys, sells, average prices and reported realized PnL'],
  ['/onchain/networks/solana/wallets/{address}/trades', 'Each stock trade (90 days) for holding time, win rate, flows and follow-cost'],
  ['/onchain/wallets/{address}/balances', 'Current stock holdings'],
  ['/onchain/networks/solana/wallets/{address}/transfers', 'Stock tokens received without a buy (evidence for low cost basis)'],
  ['/onchain/networks/solana/tokens/{mint}/pools', 'Meteora DLMM pools to inspect for LP ranges'],
  ['/onchain/networks/solana/tokens/{mint}/ohlcv/minute', 'Price 5, 30 and 60 minutes after each leader trade'],
  ['/onchain/networks/solana/tokens/{address}', 'Live reference price and decimals for the swap guard'],
];

export default function MethodPage() {
  const snap = getSnapshot();
  return (
    <article className="mx-auto max-w-3xl space-y-10 leading-relaxed">
      <header>
        <p className="eyebrow mb-2">Method</p>
        <h1 className="font-display text-4xl font-bold tracking-tight">How a wallet earns &ldquo;proven&rdquo;</h1>
        <p className="mt-3 text-mute">
          Every threshold below is read from <code>config/filters.ts</code>, the same file the snapshot builder uses. Snapshot built {snap ? fmtTime(snap.generated_at) : 'n/a'}
          {snap && <> with {fmtNum(snap.calls.coingecko)} CoinGecko, {fmtNum(snap.calls.meteora)} Meteora and {fmtNum(snap.calls.rpc)} Solana RPC calls ({snap.errors.length} errors).</>}
        </p>
      </header>

      <section>
        <h2 className="font-display text-2xl font-bold">1. Profit that comes from trading</h2>
        <p className="mt-2">
          CoinGecko&rsquo;s realized PnL treats tokens that arrive by transfer as bought at $0. A wallet that receives stock tokens from an issuer or exchange and sells them looks hugely profitable. We use <strong>matched PnL</strong> instead: for each token, min(tokens bought, tokens sold) × (average sell price − average buy price). Only volume with an on-chain buy behind it counts.
        </p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">2. Not a bot, market maker or vault</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Under {FILTERS.minCostBasisCoverage * 100}% of sold tokens covered by a buy: flagged (profit can&rsquo;t be verified).</li>
          <li>Buys and sells within {FILTERS.mmBalanceTolerance * 100}% of each other over {fmtNum(FILTERS.mmMinTrades)}+ trades: market maker.</li>
          <li>More than {FILTERS.maxTradesPerDay} trades per active day: bot.</li>
          <li>Median hold under {fmtDuration(FILTERS.minMedianHoldSeconds)}: flipper.</li>
          <li>Over {FILTERS.maxWrapperArbShare * 100}% of trades swap one wrapper of a stock into another (xStocks ↔ Ondo ↔ Backpack): arbitrage.</li>
          <li>CoinGecko label {FILTERS.excludedLabels.map((l) => `“${l}”`).join(', ')}: pool vault, excluded.</li>
        </ul>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">3. Enough history, then a score</h2>
        <p className="mt-2">
          A wallet needs at least {SCORE.minClosedTrades} closed trades (buys matched to later sells, first in first out) over at least {SCORE.minActiveSpanDays} days, in the last {SCORE.tradeLookbackDays} days, and positive matched PnL. Then it is scored out of 100:
        </p>
        <table className="tbl mt-3">
          <thead><tr><th>Part</th><th className="r">Points</th><th>Full credit at</th></tr></thead>
          <tbody>
            <tr><td>Matched PnL (log scale, losses score 0)</td><td className="r num">{SCORE.weights.matchedPnl}</td><td className="num">${fmtNum(SCORE.fullPnlUsd)}</td></tr>
            <tr><td>Win rate of closed trades</td><td className="r num">{SCORE.weights.consistency}</td><td>100%</td></tr>
            <tr><td>Number of closed trades</td><td className="r num">{SCORE.weights.sample}</td><td className="num">{SCORE.fullSampleTrades}</td></tr>
            <tr><td>Days active</td><td className="r num">{SCORE.weights.span}</td><td className="num">{SCORE.fullSpanDays} days</td></tr>
            <tr><td>Overall wallet PnL positive (CoinGecko, as reported)</td><td className="r num">{SCORE.weights.overall}</td><td>yes/no</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">4. Flows and LP positions</h2>
        <p className="mt-2">
          Net flow is buys minus sells by proven wallets only, all wrappers of a stock combined; swaps between wrappers of the same stock are left out. LP ranges come from Meteora DLMM: we find position owners with Solana RPC, then read each owner&rsquo;s open positions from Meteora. Meteora quotes ranges in the pool&rsquo;s quote token (USDC or SOL); we convert to USD using the CoinGecko price.
        </p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">4b. Proven liquidity providers</h2>
        <p className="mt-2">
          LPs are judged separately from traders, on their Meteora position history in the tracked stock pools (open and closed, from <code>/positions/&#123;pool&#125;/pnl?status=all</code>). Closed positions give realized PnL; open ones are marked to today&rsquo;s price. Proven needs at least {LP_SCORE.minClosedPositions} closed positions over {LP_SCORE.minSpanDays}+ days, realized PnL above zero, and open losses smaller than that. Score: realized PnL {LP_SCORE.weights.realizedPnl} (log scale, full at ${fmtNum(LP_SCORE.fullPnlUsd)}), closed positions in profit {LP_SCORE.weights.winRate}, number closed {LP_SCORE.weights.sample} (full at {LP_SCORE.fullClosedPositions}), days active {LP_SCORE.weights.span} (full at {LP_SCORE.fullSpanDays}).
        </p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">5. The cost of following</h2>
        <p className="mt-2">
          For each stock trade a proven wallet made in the last {FOLLOW.lookbackDays} days, the follower enters {FOLLOW.delaysMin.join(', ')} minutes later at the CoinGecko minute close, paying slippage estimated as 2 × trade size ÷ liquidity (liquidity = 2 × CoinGecko total reserve across the token&rsquo;s pools, since Jupiter routes across them). Both are marked to the current price. This is an estimate, not a backtest of fills.
        </p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">6. The swap guard</h2>
        <p className="mt-2">A follow swap runs through Jupiter and is signed in your own wallet. The server withholds the transaction unless:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Jupiter&rsquo;s price is within {GUARD.maxPriceDeviationPct}% of CoinGecko&rsquo;s live onchain price,</li>
          <li>price impact is at most {GUARD.maxSlippagePct}% (also the slippage limit sent to Jupiter), and</li>
          <li>the CoinGecko price is under {fmtDuration(GUARD.maxPriceAgeSec)} old.</li>
        </ul>
        <p className="mt-2 text-mute">If the wallet data is over {fmtDuration(GUARD.maxSnapshotAgeSec)} old you get a warning, not a block.</p>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">Limits</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-mute">
          <li>Wallets come from CoinGecko&rsquo;s top traders and holders lists, so smaller skilled wallets can be missed. Not every seed wallet is scored, to stay within the call budget.</li>
          <li>Trade history is paged up to a cap per wallet; wallets that hit it are marked.</li>
          <li>Follow-cost uses minute closes, not order-book fills, and ignores fees.</li>
          <li>Wallets are shown by address only. We do not try to identify the people behind them.</li>
          <li>Perpetuals and other derivatives are out of scope.</li>
        </ul>
      </section>

      <section>
        <h2 className="font-display text-2xl font-bold">Data sources</h2>
        <p className="mt-2">Powered by <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">CoinGecko API</a>. Endpoints used:</p>
        <table className="tbl mt-3">
          <tbody>
            {ENDPOINTS.map(([e, why]) => (
              <tr key={e}><td className="num text-xs">{e}</td><td className="text-sm">{why}</td></tr>
            ))}
            <tr><td className="num text-xs">dlmm.datapi.meteora.ag /pools, /positions/&#123;pool&#125;/pnl</td><td className="text-sm">Meteora DLMM pools and open position ranges</td></tr>
            <tr><td className="num text-xs">Solana RPC getProgramAccounts</td><td className="text-sm">Owners of DLMM positions in each pool</td></tr>
            <tr><td className="num text-xs">api.jup.ag /swap/v2/order, /execute</td><td className="text-sm">Swap quotes and sending your signed swap</td></tr>
          </tbody>
        </table>
      </section>
    </article>
  );
}
