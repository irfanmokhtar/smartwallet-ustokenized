import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtPct, fmtTime, fmtUsd, shortAddr } from '@/lib/format';
import { Calc } from '@/components/Src';
import { Sources, StatusBadge } from '@/components/bits';

export default async function LpPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const snap = getSnapshot();
  const w = snap?.lp_wallets?.[address];
  if (!snap || !w) notFound();
  const s = w.score;
  const how = `Source: Meteora /positions/{pool}/pnl?status=all\nFetched: ${fmtTime(w.fetched_at)}`;
  const open = snap.stocks.flatMap((x) => x.lp.flatMap((p) => p.positions.filter((q) => q.owner === address).map((q) => ({ ...q, ticker: x.ticker, poolName: p.name }))));

  return (
    <div className="space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2"><Link href="/lps">Liquidity providers</Link> / {shortAddr(address)}</p>
          <h1 className="num break-all text-xl font-semibold sm:text-2xl">{address}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-mute">
            <StatusBadge status={s.status} /> as LP
            {w.trader_status && snap.wallets[address] && <Link href={`/wallet/${address}`}>Also scored as a trader: {w.trader_status === 'qualified' ? 'proven' : w.trader_status}</Link>}
            <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer">Solscan</a>
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-mute">LP score</p>
          <p className="font-display text-5xl font-extrabold leading-none">{s.total.toFixed(0)}<span className="text-xl text-mute">/100</span></p>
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
          <p className="mt-3 text-xs text-mute">PnL already includes fees (Meteora: withdrawals + fees + current value − deposits). {s.feesUsd > 0 && s.realizedPnlUsd + s.unrealizedPnlUsd < s.feesUsd ? `Fees of ${fmtUsd(s.feesUsd)} did not cover losses from price moves.` : ''}</p>
          <table className="tbl mt-4">
            <thead><tr><th>Pool</th><th className="r">Positions</th><th className="r">Closed</th><th className="r">Realized</th><th className="r">Open (marked)</th><th className="r">Fees</th></tr></thead>
            <tbody>
              {w.pools.map((p) => (
                <tr key={p.pool}>
                  <td><Link href={`/stock/${p.ticker}`}>{p.name}</Link> <a className="num text-xs" href={`https://app.meteora.ag/dlmm/${p.pool}`} target="_blank" rel="noreferrer">{shortAddr(p.pool)}</a></td>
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
          <table className="tbl mt-3">
            <thead><tr><th>Pool</th><th className="r">Range (USD)</th><th>Against price</th><th className="r">PnL</th></tr></thead>
            <tbody>
              {open.map((q) => (
                <tr key={q.position}>
                  <td>{q.poolName}</td>
                  <td className="r num">{fmtUsd(q.min_price_usd, { price: true })} – {fmtUsd(q.max_price_usd, { price: true })}</td>
                  <td className="text-sm">{q.stance === 'above' ? 'Above: holds the stock, sells into a rise' : q.stance === 'below' ? `Below: holds ${q.quote_symbol}, buys a dip` : 'Around: two-sided'}{q.is_out_of_range ? ' (out of range)' : ''}</td>
                  <td className="r num">{fmtUsd(q.pnl_usd, { signed: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-mute">Open positions from the main snapshot ({fmtTime(snap.generated_at)}); up to 40 owners per pool were read there.</p>
        </section>
      )}
      <Sources meteora rpc />
    </div>
  );
}
