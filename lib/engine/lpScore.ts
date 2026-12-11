import { LP_SCORE } from '../../config/filters';

export interface LpPosition {
  isClosed: boolean;
  createdAt: number;
  closedAt: number | null;
  depositsUsd: number;
  withdrawalsUsd: number;
  feesUsd: number;
  /** Meteora pnlUsd: realized for closed positions, marked to current price for open ones. */
  pnlUsd: number;
}

export interface LpScore {
  status: 'qualified' | 'unproven' | 'unprofitable';
  total: number;
  components: { key: string; label: string; points: number; max: number; explain: string }[];
  reasons: string[];
  positions: number;
  closed: number;
  open: number;
  realizedPnlUsd: number;
  unrealizedPnlUsd: number;
  feesUsd: number;
  depositsUsd: number;
  /** Total PnL / total deposits, percent. */
  returnPct: number | null;
  /** Share of closed positions with positive PnL. */
  winRate: number | null;
  spanDays: number | null;
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export function scoreLp(ps: LpPosition[], nowTs: number, cfg = LP_SCORE): LpScore {
  const closed = ps.filter((p) => p.isClosed);
  const open = ps.filter((p) => !p.isClosed);
  const sum = (xs: LpPosition[], f: (p: LpPosition) => number) => xs.reduce((a, p) => a + f(p), 0);
  const realized = sum(closed, (p) => p.pnlUsd);
  const unrealized = sum(open, (p) => p.pnlUsd);
  const deposits = sum(ps, (p) => p.depositsUsd);
  const winRate = closed.length ? closed.filter((p) => p.pnlUsd > 0).length / closed.length : null;
  const starts = ps.map((p) => p.createdAt).filter((t) => t > 0);
  const ends = ps.map((p) => (p.isClosed ? (p.closedAt ?? p.createdAt) : nowTs));
  const spanDays = starts.length ? (Math.max(...ends) - Math.min(...starts)) / 86400 : null;

  const w = cfg.weights;
  const components = [
    {
      key: 'realizedPnl',
      label: 'Realized PnL on closed positions',
      points: r6(realized > 0 ? Math.min(w.realizedPnl * (Math.log10(1 + realized) / Math.log10(1 + cfg.fullPnlUsd)), w.realizedPnl) : 0),
      max: w.realizedPnl,
      explain: `${usd(realized)} realized (full credit at ${usd(cfg.fullPnlUsd)}, log scale; losses score 0).`,
    },
    {
      key: 'winRate',
      label: 'Closed positions in profit',
      points: r6(w.winRate * (winRate ?? 0)),
      max: w.winRate,
      explain: winRate === null ? 'No closed positions yet.' : `${Math.round(winRate * 100)}% of ${closed.length} closed positions made money.`,
    },
    {
      key: 'sample',
      label: 'Closed positions',
      points: r6(w.sample * Math.min(closed.length / cfg.fullClosedPositions, 1)),
      max: w.sample,
      explain: `${closed.length} closed (full credit at ${cfg.fullClosedPositions}; minimum ${cfg.minClosedPositions}).`,
    },
    {
      key: 'span',
      label: 'Time providing liquidity',
      points: r6(w.span * Math.min((spanDays ?? 0) / cfg.fullSpanDays, 1)),
      max: w.span,
      explain: spanDays === null ? 'No dated positions.' : `${spanDays.toFixed(1)} days (full credit at ${cfg.fullSpanDays}; minimum ${cfg.minSpanDays}).`,
    },
  ];
  const total = r6(components.reduce((a, c) => a + c.points, 0));

  const reasons: string[] = [];
  let status: LpScore['status'];
  if (closed.length < cfg.minClosedPositions || spanDays === null || spanDays < cfg.minSpanDays) {
    status = 'unproven';
    if (closed.length < cfg.minClosedPositions) reasons.push(`Only ${closed.length} closed position${closed.length === 1 ? '' : 's'} (need ${cfg.minClosedPositions}); open positions are still marked to market.`);
    if (spanDays === null || spanDays < cfg.minSpanDays) reasons.push(`Active ${spanDays === null ? 'n/a' : spanDays.toFixed(1)} days (need ${cfg.minSpanDays}).`);
  } else if (realized <= 0 || realized + unrealized <= 0) {
    status = 'unprofitable';
    reasons.push(realized <= 0 ? `Closed positions lost ${usd(-realized)} in total.` : `Open positions are down ${usd(-unrealized)}, more than the ${usd(realized)} realized.`);
  } else {
    status = 'qualified';
    reasons.push(`${usd(realized)} realized over ${closed.length} closed positions and ${spanDays.toFixed(0)} days; open positions ${unrealized >= 0 ? 'up' : 'down'} ${usd(Math.abs(unrealized))}.`);
  }

  return {
    status,
    total,
    components,
    reasons,
    positions: ps.length,
    closed: closed.length,
    open: open.length,
    realizedPnlUsd: realized,
    unrealizedPnlUsd: unrealized,
    feesUsd: sum(ps, (p) => p.feesUsd),
    depositsUsd: deposits,
    returnPct: deposits > 0 ? ((realized + unrealized) / deposits) * 100 : null,
    winRate,
    spanDays,
  };
}
