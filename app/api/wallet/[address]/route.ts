/**
 * Live per-wallet refresh: CoinGecko wallet PnL + balances, recomputed with the same
 * engine functions as the snapshot. Server-only; key never reaches the client.
 * Cached per address for 120 s.
 */
import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { cg, describeCgError, LIVE_REQUEST } from '@/lib/server/coingecko';
import { aggregateCoverage, costBasisCoverage, matchedPnl, parseTradeStats } from '@/lib/engine/pnl';
import { getSnapshot } from '@/lib/server/snapshot';
import { rateLimit } from '@/lib/server/limits';

export const maxDuration = 30;

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const fetchLive = unstable_cache(
  async (address: string, mints: string[]) => {
    const client = cg();
    const at = new Date().toISOString();
    const [pnl, bal] = await Promise.allSettled([
      client.onchain.wallets.pnl.get(address, { networks: 'solana', per_page: 300 }, LIVE_REQUEST),
      client.onchain.wallets.balances.get(address, { networks: 'solana', per_page: 100 } as never, LIVE_REQUEST),
    ]);
    const mintSet = new Set(mints);
    const out: Record<string, unknown> = { address, fetched_at: at };

    if (pnl.status === 'fulfilled') {
      const attrs = (pnl.value as any).data?.attributes ?? {};
      const rows = (attrs.token_stats ?? []).filter((t: any) => mintSet.has(t.address));
      const stats = rows.map((r: any) => ({ mint: r.address, symbol: r.symbol, s: parseTradeStats(r) }));
      const src = '/onchain/wallets/{address}/pnl?networks=solana';
      out.pnl = {
        source_endpoint: src,
        fetched_at: at,
        cg_reported_realized_total: Number(attrs.total_realized_pnl_usd ?? NaN),
        cg_reported_realized_stocks: stats.reduce((a: number, x: any) => a + x.s.realized_pnl_usd, 0),
        matched_pnl_stocks: stats.reduce((a: number, x: any) => a + matchedPnl(x.s), 0),
        cost_basis_coverage: aggregateCoverage(stats.map((x: any) => x.s)),
        per_token: stats.map((x: any) => ({ mint: x.mint, symbol: x.symbol, reported: x.s.realized_pnl_usd, matched: matchedPnl(x.s), coverage: costBasisCoverage(x.s) })),
      };
    } else out.pnl = { error: describeCgError(pnl.reason), source_endpoint: '/onchain/wallets/{address}/pnl' };

    if (bal.status === 'fulfilled') {
      const rows = ((bal.value as any).data?.attributes?.balances ?? []).filter((b: any) => mintSet.has(b.address));
      out.holdings = {
        source_endpoint: '/onchain/wallets/{address}/balances?networks=solana',
        fetched_at: at,
        rows: rows.map((b: any) => ({ mint: b.address, symbol: b.symbol, balance: Number(b.balance ?? 0), price_usd: b.price_usd == null ? null : Number(b.price_usd), value_usd: b.value_usd == null ? null : Number(b.value_usd) })),
      };
    } else out.holdings = { error: describeCgError(bal.reason), source_endpoint: '/onchain/wallets/{address}/balances' };
    return out;
  },
  ['wallet-live'],
  { revalidate: 120 },
);

export async function GET(req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  if (!SOLANA_ADDRESS.test(address)) return NextResponse.json({ error: 'invalid Solana address' }, { status: 400 });
  const limited = rateLimit(req, 'wallet', true);
  if (limited) return limited;
  const snap = getSnapshot();
  const mints = snap ? snap.stocks.flatMap((s) => s.wrappers.map((w) => w.mint)) : [];
  if (!mints.length) return NextResponse.json({ error: 'snapshot missing: run npm run snapshot' }, { status: 503 });
  try {
    return NextResponse.json(await fetchLive(address, mints));
  } catch (err) {
    return NextResponse.json({ error: describeCgError(err) }, { status: 502 });
  }
}
