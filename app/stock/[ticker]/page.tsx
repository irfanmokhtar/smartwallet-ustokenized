import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtNum, fmtPct, fmtTime, fmtUsd, shortAddr, tokenSymbol } from '@/lib/format';
import { Calc, Src } from '@/components/Src';
import { Sources, Sparkline } from '@/components/bits';
import { LpLadder } from '@/components/LpLadder';
import { FollowPanel } from '@/components/FollowPanel';
import { mergeFills } from '@/lib/engine/trades';
import { VENUE_SHORT, poolUrl, venueOf } from '@/lib/venues';

export default async function StockPage({ params }: { params: Promise<{ ticker: string }> }) {
  const { ticker } = await params;
  const snap = getSnapshot();
  const s = snap?.stocks.find((x) => x.ticker.toLowerCase() === ticker.toLowerCase());
  if (!snap || !s) notFound();

  const m = s.tokenized_market;
  const proven = Object.values(snap.lp_wallets ?? {}).filter((x) => x.score.status === 'qualified').map((x) => x.address);
  const mints = new Map(s.wrappers.map((w) => [w.mint, w]));
  const since = Date.parse(snap.generated_at) / 1000 - 7 * 86400;
  const trades = s.qualified_wallets
    .flatMap((a) => mergeFills(snap.wallets[a]?.recent_trades ?? []).map((t) => ({ ...t, wallet: a })))
    .filter((t) => mints.has(t.mint) && !t.wrapper_swap && t.ts >= since)
    .sort((a, b) => b.ts - a.ts);
  const f = s.flows;
  const flowHow = `${s.flows_source.source_endpoint}\nFetched: ${fmtTime(s.flows_source.fetched_at)}`;

  return (
    <div className="space-y-10">
      <section className="grid gap-6 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <p className="eyebrow mb-2"><Link href="/">Flows</Link> / {s.asset_type}</p>
          <h1 className="font-display text-5xl font-extrabold tracking-tight">{s.ticker}</h1>
          <p className="text-mute">{s.name}, tokenized on Solana by {[...new Set(s.wrappers.map((w) => w.issuer_name))].join(', ')}</p>
        </div>
        <div className="panel flex flex-wrap items-center gap-6 p-4">
          <div><p className="text-xs text-mute">Tokenized price</p><p className="text-2xl"><Src s={m.price_usd} fmt={(v) => fmtUsd(v, { price: true })} /></p></div>
          <div><p className="text-xs text-mute">24h</p><p className={(m.change24h_pct.value ?? 0) >= 0 ? 'text-buy' : 'text-sell'}><Src s={m.change24h_pct} fmt={(v) => fmtPct(v, { signed: true })} /></p></div>
          <div><p className="text-xs text-mute">Tokenized market cap</p><p><Src s={m.market_cap_usd} fmt={(v) => fmtUsd(v)} /></p></div>
          <div><p className="text-xs text-mute">24h volume (all chains)</p><p><Src s={m.volume24h_usd} fmt={(v) => fmtUsd(v)} /></p></div>
          <div><p className="text-xs text-mute">7 days</p><Sparkline values={m.sparkline7d.value ?? []} width={140} height={36} /></div>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6">
          <div className="panel p-5">
            <h2 className="font-display text-xl font-bold">Proven-wallet flow, 7 days</h2>
            {f ? (
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div><dt className="text-xs text-mute">Net</dt><dd className={`text-2xl ${f.net7d >= 0 ? 'text-buy' : 'text-sell'}`}><Calc text={fmtUsd(f.net7d, { signed: true })} how={flowHow} /></dd></div>
                <div><dt className="text-xs text-mute">Bought</dt><dd><Calc text={fmtUsd(f.buy7d)} how={flowHow} /></dd></div>
                <div><dt className="text-xs text-mute">Sold</dt><dd><Calc text={fmtUsd(f.sell7d)} how={flowHow} /></dd></div>
                <div><dt className="text-xs text-mute">Wallets</dt><dd className="num">{f.buyers7d} buying · {f.sellers7d} selling</dd></div>
              </dl>
            ) : (
              <p className="na mt-2">n/a: no proven wallet traded {s.ticker} in the last 7 days.</p>
            )}
            {trades.length > 0 && (
              <div className="mt-5 overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th>When</th><th>Wallet</th><th>Side</th><th>Token</th><th className="r">Size</th><th className="r">Price</th><th className="r">Tx</th></tr></thead>
                  <tbody>
                    {trades.slice(0, 15).map((t) => (
                      <tr key={t.tx + t.side + t.mint}>
                        <td className="num text-xs">{fmtTime(t.ts).slice(5)}</td>
                        <td><Link className="num" href={`/wallet/${t.wallet}`}>{shortAddr(t.wallet)}</Link></td>
                        <td className={`num font-semibold uppercase ${t.side === 'buy' ? 'text-buy' : 'text-sell'}`}>{t.side}</td>
                        <td className="text-xs">{tokenSymbol(mints.get(t.mint)?.symbol ?? '', s.ticker)}</td>
                        <td className="r num">{fmtUsd(t.usd)}</td>
                        <td className="r num">{fmtUsd(t.price_usd, { price: true })}</td>
                        <td className="r"><a className="text-xs" href={`https://solscan.io/tx/${t.tx}`} target="_blank" rel="noreferrer">view</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-mute">From /onchain/networks/solana/wallets/{'{address}'}/trades. Showing {Math.min(15, trades.length)} of {trades.length}.</p>
              </div>
            )}
          </div>

          <div className="panel p-5">
            <h2 className="font-display text-xl font-bold">Liquidity providers</h2>
            <p className="mt-1 text-sm text-mute">Where LPs placed their price ranges on Meteora DLMM, Raydium CLMM and Orca. Ranges show which way they expect price to go, or where they are willing to trade. Largest pools first.</p>
            {s.lp.length === 0 && <p className="na mt-3">n/a: no Meteora, Raydium CLMM or Orca pool for {s.ticker} quoted in USDC/USDT/SOL with at least $10k liquidity.</p>}
            {[...s.lp].sort((a, b) => (b.reserve_usd.value ?? 0) - (a.reserve_usd.value ?? 0)).map((p) => {
              const v = venueOf(p.venue);
              return (
                <div key={p.address} className="mt-6">
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold">
                      {p.name} <span className="ml-1 rounded border border-rule px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-mute">{VENUE_SHORT[v]}</span>{' '}
                      <a className="num text-xs" href={poolUrl(p.venue, p.address)} target="_blank" rel="noreferrer">{shortAddr(p.address)}</a>
                    </h3>
                    <p className="text-xs text-mute">
                      Liquidity <Src s={p.reserve_usd} fmt={(x) => fmtUsd(x)} /> ·{' '}
                      {v === 'meteora' ? (
                        <>{p.summary.positions} open positions from {p.owners_checked} of {p.owners_total} owners</>
                      ) : (
                        <Calc
                          text={`${p.summary.positions} largest of ${p.positions_total ?? '?'} open positions, ${p.owners_checked} owners`}
                          how={`Positions with liquidity > 0 from RPC getProgramAccounts, ranked by current value.\nRead in detail: ${p.positions_checked} (${fmtUsd(p.checked_value_usd ?? null)} of ${fmtUsd(p.open_value_usd ?? null)} open value)\nFetched: ${fmtTime(p.fetched_at)}`}
                        />
                      )}
                    </p>
                  </div>
                  <LpLadder pool={p} provenLps={proven} />
                </div>
              );
            })}
            <Sources onchain meteora rpc clmm />
          </div>
        </div>

        <aside className="space-y-6">
          <FollowPanel
            ticker={s.ticker}
            wrappers={s.wrappers.map((w) => ({ mint: w.mint, symbol: w.symbol, issuer: w.issuer_name }))}
            suggestedSide={f && f.net7d < 0 ? 'sell' : 'buy'}
          />
          <div className="panel overflow-x-auto">
            <h2 className="px-4 pt-4 font-display text-lg font-bold">Wrappers on Solana</h2>
            <table className="tbl mt-1">
              <thead><tr><th>Token</th><th className="r">Price</th><th className="r">Solana vol 24h</th><th className="r">Liquidity</th></tr></thead>
              <tbody>
                {s.wrappers.map((w) => (
                  <tr key={w.mint}>
                    <td>
                      <span className="font-semibold">{tokenSymbol(w.symbol, s.ticker)}</span> <span className="text-xs text-mute">{w.issuer_name}</span>
                      <div><a className="num text-[11px]" href={`https://solscan.io/token/${w.mint}`} target="_blank" rel="noreferrer">{shortAddr(w.mint)}</a></div>
                    </td>
                    <td className="r"><Src s={w.price_usd} fmt={(v) => fmtUsd(v, { price: true })} /></td>
                    <td className="r"><Src s={w.volume24h_solana_usd} fmt={(v) => fmtUsd(v)} /></td>
                    <td className="r"><Src s={w.reserve_usd} fmt={(v) => fmtUsd(v)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 pb-4"><Sources cg onchain /></div>
          </div>
          <p className="text-xs text-mute">{fmtNum(s.qualified_wallets.length)} proven wallets have traded {s.ticker}.</p>
        </aside>
      </section>
    </div>
  );
}
