import type { LpPoolEntry } from '@/lib/snapshot-types';
import { fmtUsd, shortAddr } from '@/lib/format';

const COLOR = { above: 'var(--color-sell)', around: 'var(--color-engrave)', below: 'var(--color-buy)' } as const;

/**
 * Each open LP position (Meteora DLMM, Raydium CLMM, Orca) as a bar from its min to max price (USD), against the reference price.
 * Ranges are in the pool's quote token (Meteora's quote, or 1.0001^tick for CLMM); USD = range × CoinGecko price / pool price.
 */
export function LpLadder({ pool, provenLps = [] }: { pool: LpPoolEntry; provenLps?: string[] }) {
  const provenLp = new Set(provenLps);
  const rows = pool.positions
    .filter((p) => p.min_price_usd !== null && p.max_price_usd !== null)
    .sort((a, b) => (a.min_price_usd! + a.max_price_usd!) - (b.min_price_usd! + b.max_price_usd!));
  const ref = pool.reference_price.value;
  if (!rows.length || ref === null) return <p className="na text-sm">n/a: {ref === null ? 'no CoinGecko reference price to convert ranges to USD' : 'no open positions'}</p>;

  // Clip the axis to ±60% of price so one very wide range doesn't flatten the rest.
  const lo = Math.max(Math.min(...rows.map((r) => r.min_price_usd!)), ref * 0.4);
  const hi = Math.min(Math.max(...rows.map((r) => r.max_price_usd!)), ref * 1.6);
  const W = 640;
  const L = 8;
  const R = 8;
  const rowH = 9;
  const top = 22;
  const H = top + rows.length * rowH + 22;
  const x = (v: number) => L + ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo || 1)) * (W - L - R);
  const ticks = [lo, (lo + ref) / 2, ref, (ref + hi) / 2, hi];

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${rows.length} LP ranges against price ${fmtUsd(ref, { price: true })}`}>
        {ticks.map((t, i) => (
          <text key={i} x={x(t)} y={H - 6} textAnchor="middle" className="fill-mute font-mono text-[10px]">{fmtUsd(t, { price: true })}</text>
        ))}
        {rows.map((p, i) => {
          const y = top + i * rowH;
          const proven = p.owner_status === 'qualified' || provenLp.has(p.owner);
          return (
            <g key={p.position}>
              <title>{`${shortAddr(p.owner)}${p.owner_status ? ` (${p.owner_status})` : ''}: ${fmtUsd(p.min_price_usd, { price: true })} – ${fmtUsd(p.max_price_usd, { price: true })}, ${p.stance} price${p.value_usd != null ? `, value ${fmtUsd(p.value_usd)}` : ''}${p.pnl_usd !== null ? `, PnL ${fmtUsd(p.pnl_usd, { signed: true })}` : ''}`}</title>
              <rect x={x(p.min_price_usd!)} y={y} width={Math.max(x(p.max_price_usd!) - x(p.min_price_usd!), 2)} height={rowH - 3} rx={1.5} fill={COLOR[p.stance]} opacity={proven ? 1 : 0.55} stroke={proven ? 'var(--color-ink)' : 'none'} strokeWidth={1} />
            </g>
          );
        })}
        <line x1={x(ref)} x2={x(ref)} y1={10} y2={H - 18} stroke="var(--color-ink)" strokeWidth={1.25} strokeDasharray="3 3" />
        <text x={x(ref)} y={10} textAnchor="middle" className="fill-ink font-mono text-[10px] font-semibold">price {fmtUsd(ref, { price: true })}</text>
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-mute">
        <span><i className="mr-1 inline-block h-2 w-3 rounded-sm bg-sell align-middle" />Above price: holds the stock, sells into a rise ({pool.summary.above} {pool.summary.above === 1 ? "owner" : "owners"})</span>
        <span><i className="mr-1 inline-block h-2 w-3 rounded-sm bg-engrave align-middle" />Around price: two-sided ({pool.summary.around})</span>
        <span><i className="mr-1 inline-block h-2 w-3 rounded-sm bg-buy align-middle" />Below price: holds {pool.quote_symbol}, buys a dip ({pool.summary.below})</span>
        <span>Outlined: proven trader or LP</span>
      </figcaption>
    </figure>
  );
}
