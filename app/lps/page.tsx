import Link from 'next/link';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtNum, fmtPct, fmtTime, fmtUsd, shortAddr } from '@/lib/format';
import { Calc } from '@/components/Src';
import { Sources, StatusBadge } from '@/components/bits';
import { LP_SCORE } from '@/config/filters';

const TABS = [
  { key: 'qualified', label: 'Proven' },
  { key: 'unproven', label: 'Unproven' },
  { key: 'unprofitable', label: 'Unprofitable' },
] as const;

export default async function LpsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: raw } = await searchParams;
  const status = TABS.find((t) => t.key === raw)?.key ?? 'qualified';
  const snap = getSnapshot();
  const all = Object.values(snap?.lp_wallets ?? {});
  if (!snap || !snap.lp_wallets_meta) return <p className="na">n/a: LP leaderboard not built yet. Run <code>npm run snapshot:lp</code>.</p>;
  const meta = snap.lp_wallets_meta;
  const rows = all.filter((w) => w.score.status === status).sort((a, b) => b.score.total - a.score.total || b.score.realizedPnlUsd - a.score.realizedPnlUsd);
  const how = (at: string) => `Source: Meteora /positions/{pool}/pnl?status=all\nOwners: Solana RPC getProgramAccounts\nFetched: ${fmtTime(at)}`;

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow mb-2">Meteora DLMM · tokenized-stock pools</p>
        <h1 className="font-display text-4xl font-bold tracking-tight">Liquidity providers</h1>
        <p className="mt-2 max-w-3xl text-mute">
          Every wallet with an open position in the {meta.pools} stock pools we track, judged on its whole position history in those pools. Proven means at least {LP_SCORE.minClosedPositions} closed positions over {LP_SCORE.minSpanDays}+ days, with closed positions in profit overall and open positions not wiping that out. Open-position PnL is marked to today&rsquo;s price, so it can still change.
        </p>
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link key={t.key} href={`/lps?status=${t.key}`} aria-current={t.key === status ? 'page' : undefined} className={`rounded-full border px-3 py-1 text-sm no-underline ${t.key === status ? 'border-ink bg-ink text-card' : 'border-rule bg-card text-ink hover:border-ink'}`}>
            {t.label} <span className="num opacity-70">{all.filter((w) => w.score.status === t.key).length}</span>
          </Link>
        ))}
      </nav>
      <div className="panel overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>LP wallet</th><th className="r">Score</th><th className="r">Realized</th><th className="r">Open (marked)</th><th className="r" title="Included in realized and open PnL">Fees earned</th><th className="r">Return</th><th className="r">Closed in profit</th><th className="r">Closed</th><th>Stocks</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 200).map((w) => {
              const s = w.score;
              return (
                <tr key={w.address}>
                  <td>
                    <Link className="num" href={`/lp/${w.address}`}>{shortAddr(w.address)}</Link> <StatusBadge status={s.status} />
                    {w.trader_status && <span className="ml-1 text-[11px] text-mute">trader: {w.trader_status === 'qualified' ? 'proven' : w.trader_status}</span>}
                  </td>
                  <td className="r num font-semibold">{s.total.toFixed(0)}</td>
                  <td className={`r ${s.realizedPnlUsd >= 0 ? 'text-buy' : 'text-sell'}`}><Calc text={fmtUsd(s.realizedPnlUsd, { signed: true })} how={how(w.fetched_at)} /></td>
                  <td className="r"><Calc text={fmtUsd(s.unrealizedPnlUsd, { signed: true })} how={how(w.fetched_at)} /></td>
                  <td className="r"><Calc text={fmtUsd(s.feesUsd)} how={how(w.fetched_at)} /></td>
                  <td className="r num">{fmtPct(s.returnPct, { signed: true })}</td>
                  <td className="r num">{s.winRate === null ? <span className="na">n/a</span> : fmtPct(s.winRate * 100, { digits: 0 })}</td>
                  <td className="r num">{s.closed} <span className="text-xs text-mute">/ {s.positions}</span></td>
                  <td className="text-xs">{[...new Set(w.pools.map((p) => p.ticker))].map((t) => <Link key={t} href={`/stock/${t}`} className="mr-1.5">{t}</Link>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="na p-4">No LPs with this status.</p>}
      </div>
      <p className="text-xs text-mute">
        {fmtNum(meta.owners)} LP wallets across {meta.pools} pools, built {fmtTime(meta.generated_at)} with {fmtNum(meta.meteora_calls)} Meteora and {fmtNum(meta.rpc_calls)} RPC calls ({meta.errors} errors). LPs who have fully exited a pool are not found, because owners are read from open position accounts.
      </p>
      <Sources meteora rpc />
    </div>
  );
}
