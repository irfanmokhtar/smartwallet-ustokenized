import type { WalletStatus } from '@/lib/types';

const STATUS: Record<WalletStatus, { label: string; cls: string; hint: string }> = {
  qualified: { label: 'Proven', cls: 'bg-buy/10 text-buy border-buy/30', hint: 'Enough closed trades, long enough history, positive matched PnL, no bot or market-maker flags.' },
  unproven: { label: 'Unproven', cls: 'bg-mute/10 text-mute border-mute/30', hint: 'Not enough closed trades or history yet to judge.' },
  unprofitable: { label: 'Unprofitable', cls: 'bg-sell/10 text-sell border-sell/30', hint: 'Matched PnL on stock trades is zero or negative.' },
  flagged: { label: 'Flagged', cls: 'bg-warn/10 text-warn border-warn/30', hint: 'Looks like a bot, market maker, arbitrage or LP, or most tokens arrived without a buy.' },
};

export function StatusBadge({ status, hint }: { status: WalletStatus; hint?: string }) {
  const s = STATUS[status];
  return (
    <span title={hint ?? s.hint} className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider ${s.cls}`}>
      {s.label}
    </span>
  );
}

export function Sparkline({ values, width = 120, height = 32, className = '' }: { values: number[]; width?: number; height?: number; className?: string }) {
  if (values.length < 2) return <span className="na text-xs">no chart</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * width).toFixed(1)},${(height - ((v - min) / span) * (height - 4) - 2).toFixed(1)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} aria-hidden className={className}>
      <polyline points={pts} fill="none" stroke={up ? 'var(--color-buy)' : 'var(--color-sell)'} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

/** Attribution line placed directly under the data it covers (CoinGecko attribution guide). */
export function Sources({ cg = false, onchain = false, meteora = false, jupiter = false, rpc = false, clmm = false }: { cg?: boolean; onchain?: boolean; meteora?: boolean; jupiter?: boolean; rpc?: boolean; clmm?: boolean }) {
  const parts: React.ReactNode[] = [];
  if (cg) parts.push(<span key="cg">Data provided by <a href="https://www.coingecko.com" target="_blank" rel="noreferrer">CoinGecko</a></span>);
  if (onchain) parts.push(<span key="gt">On-chain data provided by <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">GeckoTerminal</a> via <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">CoinGecko API</a></span>);
  if (meteora) parts.push(<span key="m">LP positions from the <a href="https://dlmm.datapi.meteora.ag/swagger-ui/" target="_blank" rel="noreferrer">Meteora DLMM API</a></span>);
  if (rpc) parts.push(<span key="r">position owners from Solana RPC</span>);
  if (clmm) parts.push(<span key="c">Raydium CLMM and Orca positions decoded from Solana RPC program accounts and events</span>);
  if (jupiter) parts.push(<span key="j">Quotes from <a href="https://developers.jup.ag" target="_blank" rel="noreferrer">Jupiter</a></span>);
  return <p className="mt-3 text-xs text-mute">{parts.map((p, i) => (i ? [<span key={`s${i}`}> · </span>, p] : p))}</p>;
}

export function NetBar({ value, max }: { value: number; max: number }) {
  const w = max > 0 ? Math.min(Math.abs(value) / max, 1) * 50 : 0;
  return (
    <div className="relative h-3 w-full min-w-24" aria-hidden>
      <div className="absolute inset-y-0 left-1/2 w-px bg-rule" />
      <div className={`absolute inset-y-0.5 rounded-sm ${value >= 0 ? 'bg-buy' : 'bg-sell'}`} style={value >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }} />
    </div>
  );
}
