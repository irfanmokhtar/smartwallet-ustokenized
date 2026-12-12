import Link from 'next/link';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtNum, fmtPct, fmtUsd, shortAddr } from '@/lib/format';
import { Src } from '@/components/Src';
import { Sources, StatusBadge, VerdictBadge } from '@/components/bits';
import type { WalletStatus } from '@/lib/types';
import { EVIDENCE, FOLLOW } from '@/config/filters';
import { minStocksForVerdict } from '@/lib/engine/evidence';

/** What a wallet still lacks for a verdict, e.g. "4 of 10 trades · 2 of 6 stocks"; "could be luck" or "no gain after costs" when both are met. */
function verdictProgress(n: number, stocks: number, minTrades: number, minStocks: number, tested: boolean): string {
  const parts = [n < minTrades ? `${n} of ${minTrades} trades` : '', stocks < minStocks ? `${stocks} of ${minStocks} stocks` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : tested ? 'could be luck' : 'no gain after costs';
}

const TABS: { key: WalletStatus; label: string }[] = [
  { key: 'qualified', label: 'Proven' },
  { key: 'unproven', label: 'Unproven' },
  { key: 'unprofitable', label: 'Unprofitable' },
  { key: 'flagged', label: 'Flagged' },
];

export default async function WalletsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status: raw } = await searchParams;
  const status = (TABS.find((t) => t.key === raw)?.key ?? 'qualified') as WalletStatus;
  const snap = getSnapshot();
  if (!snap) return <p className="na">No snapshot yet.</p>;
  const all = Object.values(snap.wallets);
  const evc = snap.evidence_summary?.config ?? EVIDENCE;
  const rows = all
    .filter((w) => w.status === status)
    .sort((a, b) => (status === 'qualified' ? b.score.total - a.score.total : Math.abs(b.cg_reported_realized_stocks.value ?? 0) - Math.abs(a.cg_reported_realized_stocks.value ?? 0)));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-4xl font-bold tracking-tight">Spot traders</h1>
        <p className="mt-1 max-w-2xl text-mute">
          Every wallet CoinGecko listed as a top trader or top holder of a tokenized stock, judged on its own trades. <Link href="/method">How the checks work</Link>.
        </p>
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Filter by status">
        {TABS.map((t) => (
          <Link key={t.key} href={`/wallets?status=${t.key}`} aria-current={t.key === status ? 'page' : undefined} className={`rounded-full border px-3 py-1 text-sm no-underline ${t.key === status ? 'border-ink bg-ink text-card' : 'border-rule bg-card text-ink hover:border-ink'}`}>
            {t.label} <span className="num opacity-70">{all.filter((w) => w.status === t.key).length}</span>
          </Link>
        ))}
      </nav>
      <div className="panel overflow-x-auto">
        <table className="tbl tbl-sticky">
          <thead>
            <tr><th>Wallet</th><th className="r">Score</th>{status === 'qualified' && <th>Verdict</th>}<th className="r">Reported PnL</th><th className="r">Matched PnL</th><th className="r">Covered</th><th className="r">Closed trades</th><th>{status === 'qualified' ? 'Win rate' : 'Why'}</th></tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((w) => (
              <tr key={w.address}>
                <td><Link className="num" href={`/wallet/${w.address}`}>{shortAddr(w.address)}</Link> <StatusBadge status={w.status} /></td>
                <td className="r num">{w.score.total.toFixed(0)}</td>
                {status === 'qualified' && <td>{w.evidence?.verdict ? (
                  <>
                    <VerdictBadge label={w.evidence.verdict.label} reason={w.evidence.verdict.reason} />
                    {w.evidence.verdict.label === 'insufficient' && (
                      <span className="mt-1 block whitespace-nowrap text-xs text-mute" title={w.evidence.verdict.reason}>
                        {verdictProgress(w.evidence.verdict.n, w.evidence.verdict.stocks, evc.minFollowTrades, minStocksForVerdict(evc.maxPValue), w.evidence.verdict.p_value !== null)}
                      </span>
                    )}
                  </>
                ) : <span className="na" title={w.evidence ? `No trades in the last ${FOLLOW.lookbackDays} days to follow` : 'This snapshot has no evidence data yet'}>n/a</span>}</td>}
                <td className="r"><Src s={w.cg_reported_realized_stocks} fmt={(v) => fmtUsd(v, { signed: true })} /></td>
                <td className="r"><Src s={w.matched_pnl_stocks} fmt={(v) => fmtUsd(v, { signed: true })} /></td>
                <td className="r"><Src s={w.cost_basis_coverage} fmt={(v) => fmtPct(v * 100, { digits: 0 })} /></td>
                <td className="r">{w.metrics ? <Src s={w.metrics.closed_lots} fmt={(v) => fmtNum(v)} /> : <span className="na">n/a</span>}</td>
                <td className="max-w-md text-xs text-mute">
                  {status === 'qualified' && w.metrics ? <Src s={w.metrics.consistency} fmt={(v) => fmtPct(v * 100, { digits: 0 })} /> : (w.flags[0]?.reason ?? w.score.reasons[0] ?? '')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 300 && <p className="px-4 pb-3 text-xs text-mute">Showing 300 of {rows.length}.</p>}
      </div>
      <Sources onchain />
    </div>
  );
}
