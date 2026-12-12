import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSnapshot } from '@/lib/server/snapshot';
import { getLpDetail } from '@/lib/server/lpDetail';
import { LP_SCORE } from '@/config/filters';
import { fmtPct, fmtTime, fmtUsd, shortAddr } from '@/lib/format';
import { Calc } from '@/components/Src';
import { Sources, StatusBadge } from '@/components/bits';
import { VENUE_LABEL } from '@/lib/venues';
import { PoolButton } from '@/components/PoolButton';

export default async function LpPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const snap = getSnapshot();
  const w = snap?.lp_wallets?.[address];
  if (!snap || !w) notFound();
  const s = w.score;
  const how = `Sources:\n${[...new Set(w.pools.map((p) => p.source_endpoint ?? 'Meteora /positions/{pool}/pnl?status=all'))].join('\n')}\nFetched: ${fmtTime(w.fetched_at)}`;
  const history = Object.values(getLpDetail()?.clmm_positions ?? {})
    .filter((d) => d.owner === address)
    .sort((a, b) => (a.status === b.status ? (b.flows[0]?.ts ?? 0) - (a.flows[0]?.ts ?? 0) : a.status === 'open' ? -1 : 1));
  const qty = (n: number) => (n === 0 ? '0' : n.toLocaleString('en-US', { maximumFractionDigits: Math.abs(n) < 1 ? 6 : 4 }));
  const date = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 16).replace('T', ' ');
  const ACTION = { open: 'Open + deposit', increase: 'Add liquidity', decrease: 'Remove liquidity', fees: 'Collect fees' } as const;
  const open = snap.stocks.flatMap((x) => x.lp.flatMap((p) => p.positions.filter((q) => q.owner === address).map((q) => ({ ...q, ticker: x.ticker, poolName: p.name }))));

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2"><Link href="/lps">Liquidity providers</Link> / {shortAddr(address)}</p>
          <h1 className="num break-all text-xl font-semibold sm:text-2xl">{address}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-mute">
            <StatusBadge status={s.status} hint={LP_HINT[s.status as keyof typeof LP_HINT]} /> as LP
            {w.trader_status && snap.wallets[address] && <Link href={`/wallet/${address}`}>Also scored as a trader: {w.trader_status === 'qualified' ? 'proven' : w.trader_status}</Link>}
            <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer">Solscan</a>
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-mute">LP score</p>
          <p className="font-display text-5xl font-bold leading-none">{s.total.toFixed(0)}<span className="text-xl text-mute">/100</span></p>
        </div>
      </section>

      <section className={`panel border-l-4 p-4 ${s.status === 'qualified' ? 'border-l-buy' : s.status === 'unprofitable' ? 'border-l-sell' : 'border-l-mute'}`}>
        <ul className="list-disc space-y-1 pl-5 text-sm">{s.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      </section>

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="panel p-5 lg:col-span-2">
          <h2 className="font-display text-xl font-bold">Results in tracked stock pools</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-mute">Realized (closed)</dt><dd className={`text-2xl ${s.realizedPnlUsd >= 0 ? 'text-buy' : 'text-sell'}`}><Calc text={fmtUsd(s.realizedPnlUsd, { signed: true })} how={how} /></dd></div>
            <div><dt className="text-xs text-mute">Open, marked to price</dt><dd className="text-2xl"><Calc text={fmtUsd(s.unrealizedPnlUsd, { signed: true })} how={how} /></dd></div>
            <div><dt className="text-xs text-mute">Fees earned</dt><dd className="text-2xl"><Calc text={fmtUsd(s.feesUsd)} how={how} /></dd></div>
            <div><dt className="text-xs text-mute">Return on deposits</dt><dd className="text-2xl"><Calc text={fmtPct(s.returnPct, { signed: true })} how={`(realized + open PnL) / ${fmtUsd(s.depositsUsd)} deposited\n${how}`} /></dd></div>
          </dl>
          <p className="mt-3 text-xs text-mute">PnL already includes fees: withdrawals + fees + current value − deposits, all venues alike (Meteora from its API, Raydium and Orca from on-chain events valued with CoinGecko hourly prices). {feeNote(s.feesUsd, s.realizedPnlUsd + s.unrealizedPnlUsd)}</p>
          <div className="mt-4 overflow-x-auto">
            <table className="tbl">
            <thead><tr><th>Pool</th><th>Venue</th><th className="r">Positions</th><th className="r">Closed</th><th className="r">Realized</th><th className="r">Open (marked)</th><th className="r">Fees</th></tr></thead>
            <tbody>
              {w.pools.map((p) => (
                <tr key={`${p.venue ?? 'meteora'}:${p.pool}`}>
                  <td><Link href={`/stock/${p.ticker}`}>{p.name}</Link></td>
                  <td><PoolButton venue={p.venue} pool={p.pool} /></td>
                  <td className="r num">{p.positions}</td>
                  <td className="r num">{p.closed}</td>
                  <td className={`r num ${p.realized_pnl_usd >= 0 ? 'text-buy' : 'text-sell'}`}>{fmtUsd(p.realized_pnl_usd, { signed: true })}</td>
                  <td className="r num">{fmtUsd(p.unrealized_pnl_usd, { signed: true })}</td>
                  <td className="r num">{fmtUsd(p.fees_usd)}</td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
        </div>
        <div className="panel p-5">
          <h2 className="font-display text-lg font-bold">Score breakdown</h2>
          <ul className="mt-3 space-y-3">
            {s.components.map((c) => (
              <li key={c.key}>
                <div className="flex justify-between text-sm"><span>{c.label}</span><span className="num">{c.points.toFixed(1)} / {c.max}</span></div>
                <div className="mt-1 h-1.5 rounded bg-paper"><div className="h-full rounded bg-engrave" style={{ width: `${(c.points / c.max) * 100}%` }} /></div>
                <p className="mt-1 text-xs text-mute">{c.explain}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {open.length > 0 && (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-bold">Where this LP is positioned now</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="tbl">
            <thead><tr><th>Pool</th><th>Venue</th><th className="r">Range (USD)</th><th>Against price</th><th className="r">Value</th><th className="r">PnL</th></tr></thead>
            <tbody>
              {open.map((q) => (
                <tr key={q.position}>
                  <td><Link href={`/stock/${q.ticker}`}>{q.poolName}</Link></td>
                  <td><PoolButton venue={q.venue} pool={q.pool} /></td>
                  <td className="r num">{fmtUsd(q.min_price_usd, { price: true })} – {fmtUsd(q.max_price_usd, { price: true })}</td>
                  <td className="text-sm">{q.stance === 'above' ? 'Above: holds the stock, sells into a rise' : q.stance === 'below' ? `Below: holds ${q.quote_symbol}, buys a dip` : 'Around: two-sided'}{q.is_out_of_range ? ' (out of range)' : ''}</td>
                  <td className="r num">{q.value_usd === undefined ? <span className="na">n/a</span> : fmtUsd(q.value_usd)}</td>
                  <td className="r num">{q.pnl_usd === null ? <span className="na" title="See the position history below">n/a</span> : fmtUsd(q.pnl_usd, { signed: true })}</td>
                </tr>
              ))}
            </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-mute">Meteora: open positions from the main snapshot ({fmtTime(snap.generated_at)}), up to 40 owners per pool. Raydium and Orca: the largest open positions per pool by current value, read from Solana RPC.</p>
        </section>
      )}

      {history.length > 0 && (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-bold">Position history on Raydium and Orca</h2>
          <p className="mt-1 text-sm text-mute">
            Every deposit, withdrawal and fee claim, decoded from the position&rsquo;s on-chain events and valued at the CoinGecko hourly price at that time. &ldquo;vs holding&rdquo; compares what came out (plus what is still in) with simply keeping the deposited tokens, both at today&rsquo;s price: it isolates fees against impermanent loss.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th>Position</th><th>Status</th><th className="r">Range (USD)</th><th className="r">Deposited</th><th className="r">Withdrawn</th><th className="r">Fees</th><th className="r">Value now</th><th className="r">PnL</th><th className="r">vs holding</th></tr>
              </thead>
              <tbody>
                {history.map((d) => {
                  const r = d.result;
                  const src = `${d.source_endpoint}\nFound via: ${d.found_via}\nHistory: ${d.completeness_note}\nFetched: ${fmtTime(d.fetched_at)}`;
                  return (
                    <tr key={d.id}>
                      <td>
                        <Link href={`/stock/${d.ticker}`}>{d.pool_name}</Link> <PoolButton venue={d.venue} pool={d.pool} />
                        <div className="mt-1"><span className="text-xs text-mute">position </span><a className="num text-xs" href={`https://solscan.io/${d.venue === 'raydium-clmm' ? 'token' : 'account'}/${d.position}`} target="_blank" rel="noreferrer">{shortAddr(d.position)}</a></div>
                      </td>
                      <td className="text-xs">{d.status}{!d.complete && <div className="na" title={d.completeness_note}>history incomplete</div>}</td>
                      <td className="r num text-xs">{d.min_price_usd === null ? <span className="na">n/a</span> : `${fmtUsd(d.min_price_usd, { price: true })} – ${fmtUsd(d.max_price_usd, { price: true })}`}</td>
                      <td className="r num"><Calc text={fmtUsd(r.depositsUsd)} how={src} /></td>
                      <td className="r num"><Calc text={fmtUsd(r.withdrawalsUsd)} how={src} /></td>
                      <td className="r num"><Calc text={fmtUsd(r.feesUsd)} how={src} /></td>
                      <td className="r num">{fmtUsd(r.valueUsd)}</td>
                      <td className={`r num ${(r.pnlUsd ?? 0) >= 0 ? 'text-buy' : 'text-sell'}`}>
                        {r.pnlUsd === null ? <span className="na" title={r.naReason ?? ''}>n/a</span> : <Calc text={`${fmtUsd(r.pnlUsd, { signed: true })}`} how={`withdrawals ${fmtUsd(r.withdrawalsUsd)} + fees ${fmtUsd(r.feesUsd)} + value ${fmtUsd(r.valueUsd)} − deposits ${fmtUsd(r.depositsUsd)}\n= ${fmtPct(r.pnlPct, { signed: true })} on deposits\n${src}`} />}
                      </td>
                      <td className={`r num ${(r.vsHodlUsd ?? 0) >= 0 ? 'text-buy' : 'text-sell'}`}>
                        {r.vsHodlUsd === null ? <span className="na">n/a</span> : <Calc text={fmtUsd(r.vsHodlUsd, { signed: true })} how={`(value now + withdrawn + fees, tokens at today's price) − deposited tokens at today's price\nHolding would be worth ${fmtUsd(r.hodlUsd)}`} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-4 space-y-2">
            {history.map((d) => (
              <details key={d.id} className="rounded border border-rule bg-card p-3">
                <summary className="cursor-pointer text-sm">
                  <span className="font-semibold">{d.pool_name}</span> <span className="text-xs text-mute">{VENUE_LABEL[d.venue]} · {d.flows.length} event{d.flows.length === 1 ? "" : "s"} · {d.completeness_note}</span>
                </summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="tbl">
                  <thead><tr><th>Time (UTC)</th><th>Action</th><th className="r">{d.stock_symbol}</th><th className="r">{d.quote_symbol}</th><th className="r">USD then</th><th>Tx</th></tr></thead>
                  <tbody>
                    {d.flows.map((f, i) => (
                      <tr key={`${f.tx}:${f.kind}:${i}`}>
                        <td className="num text-xs">{date(f.ts)}</td>
                        <td className="text-sm">{ACTION[f.kind]}{f.mixed && <span className="na text-xs"> (shared tx with a swap)</span>}</td>
                        <td className="r num text-xs">{qty(f.stock)}</td>
                        <td className="r num text-xs">{qty(f.quote)}</td>
                        <td className="r num text-xs">{f.usd === null ? <span className="na">n/a: no price</span> : fmtUsd(f.usd)}</td>
                        <td><a className="num text-xs" href={`https://solscan.io/tx/${f.tx}`} target="_blank" rel="noreferrer">{f.tx.slice(0, 8)}…</a></td>
                      </tr>
                    ))}
                    {d.status === 'open' && (
                      <tr>
                        <td className="num text-xs">now</td>
                        <td className="text-sm">Still in the position</td>
                        <td className="r num text-xs">{qty(d.current.stock)}</td>
                        <td className="r num text-xs">{qty(d.current.quote)}</td>
                        <td className="r num text-xs">{fmtUsd(d.result.valueUsd)}</td>
                        <td />
                      </tr>
                    )}
                  </tbody>
                  </table>
                </div>
                {d.result.naReason && <p className="na mt-2 text-xs">PnL n/a: {d.result.naReason}</p>}
              </details>
            ))}
          </div>
        </section>
      )}
      <Sources onchain meteora rpc clmm />
    </div>
  );
}

/** PnL = fees + the effect of price moves, so the gap between the two is what price moves did. */
function feeNote(fees: number, pnl: number): string {
  if (!(fees > 0)) return '';
  const price = pnl - fees;
  if (pnl < 0) return `Fees of ${fmtUsd(fees)} did not cover ${fmtUsd(-price)} lost to price moves.`;
  if (price < 0) return `Price moves cost ${fmtUsd(-price)}; fees of ${fmtUsd(fees)} more than covered it.`;
  return `Price moves added ${fmtUsd(price)} on top of ${fmtUsd(fees)} in fees.`;
}

const LP_HINT = {
  qualified: `At least ${LP_SCORE.minClosedPositions} closed LP positions over ${LP_SCORE.minSpanDays}+ days, realized PnL above zero, and open losses smaller than that.`,
  unprofitable: 'Realized LP PnL at or below zero, or open losses larger than realized gains.',
  unproven: `Fewer than ${LP_SCORE.minClosedPositions} closed LP positions or less than ${LP_SCORE.minSpanDays} days of history.`,
} as const;
