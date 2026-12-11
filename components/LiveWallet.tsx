'use client';

import { useState } from 'react';
import { fmtNum, fmtPct, fmtTime, fmtUsd } from '@/lib/format';

interface Live {
  error?: string | { message: string };
  fetched_at: string;
  pnl: { error?: { message: string }; source_endpoint: string; cg_reported_realized_stocks?: number; matched_pnl_stocks?: number; cost_basis_coverage?: number | null };
  holdings: { error?: { message: string }; source_endpoint: string; rows?: { mint: string; symbol: string; balance: number; value_usd: number | null }[] };
}

/** Re-fetches this wallet's PnL and holdings from CoinGecko now (server route, cached 2 min). */
export function LiveWallet({ address }: { address: string }) {
  const [live, setLive] = useState<Live | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setErr(null);
    const r = await fetch(`/api/wallet/${address}`);
    const body = (await r.json()) as Live;
    setBusy(false);
    if (!r.ok || body.error) return setErr(typeof body.error === 'string' ? body.error : (body.error?.message ?? `Refresh failed (${r.status}).`));
    setLive(body);
  }

  return (
    <div className="panel p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Live check</h2>
        <button type="button" onClick={refresh} disabled={busy} className="rounded-lg border border-engrave px-3 py-1 text-sm font-semibold text-engrave hover:bg-engrave/5 disabled:opacity-50">
          {busy ? 'Fetching…' : live ? 'Refresh again' : 'Fetch now'}
        </button>
      </div>
      {!live && !err && <p className="mt-2 text-sm text-mute">Pull this wallet&rsquo;s current PnL and stock holdings from CoinGecko, instead of the snapshot.</p>}
      {err && <p className="mt-2 text-sm text-sell">{err}</p>}
      {live && (
        <div className="mt-3 space-y-3 text-sm">
          {live.pnl.error ? (
            <p className="na">PnL n/a: {live.pnl.error.message}</p>
          ) : (
            <dl className="grid grid-cols-3 gap-3">
              <div><dt className="text-xs text-mute">Reported</dt><dd className="num">{fmtUsd(live.pnl.cg_reported_realized_stocks, { signed: true })}</dd></div>
              <div><dt className="text-xs text-mute">Matched</dt><dd className="num">{fmtUsd(live.pnl.matched_pnl_stocks, { signed: true })}</dd></div>
              <div><dt className="text-xs text-mute">Cost basis</dt><dd className="num">{live.pnl.cost_basis_coverage == null ? 'n/a' : fmtPct(live.pnl.cost_basis_coverage * 100, { digits: 0 })}</dd></div>
            </dl>
          )}
          {live.holdings.error ? (
            <p className="na">Holdings n/a: {live.holdings.error.message}</p>
          ) : live.holdings.rows?.length ? (
            <ul className="space-y-1">
              {live.holdings.rows.map((h) => (
                <li key={h.mint} className="flex justify-between"><span>{h.symbol}</span><span className="num">{fmtNum(h.balance, 4)} · {fmtUsd(h.value_usd)}</span></li>
              ))}
            </ul>
          ) : (
            <p className="text-mute">Holds no tracked stock tokens right now.</p>
          )}
          <p className="text-[11px] text-mute">{live.pnl.source_endpoint} and {live.holdings.source_endpoint}, fetched {fmtTime(live.fetched_at)}. Data provided by CoinGecko.</p>
        </div>
      )}
    </div>
  );
}
