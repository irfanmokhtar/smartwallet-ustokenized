import type { StockTrade } from '../types';

export type WalletTrade = StockTrade & { wallet: string };

export interface FlowSummary {
  net24h: number;
  net7d: number;
  buy7d: number;
  sell7d: number;
  wallets24h: number;
  wallets7d: number;
  buyers7d: number;
  sellers7d: number;
  trades7d: number;
  perWrapper7d: Record<string, number>;
}

const DAY = 86400;

/** Net USD flow (buys − sells) per underlying stock over 24h and 7d, with distinct-wallet counts. */
export function netFlows(trades: WalletTrade[], underlyingByMint: Map<string, string>, now: number): Record<string, FlowSummary> {
  const out: Record<string, FlowSummary & { _w24: Set<string>; _w7: Set<string>; _b: Set<string>; _s: Set<string> }> = {};
  for (const t of trades) {
    if (t.wrapper_swap || t.ts < now - 7 * DAY || t.ts > now) continue;
    const u = underlyingByMint.get(t.mint);
    if (!u) continue;
    const f = (out[u] ??= {
      net24h: 0, net7d: 0, buy7d: 0, sell7d: 0, wallets24h: 0, wallets7d: 0, buyers7d: 0, sellers7d: 0, trades7d: 0, perWrapper7d: {},
      _w24: new Set(), _w7: new Set(), _b: new Set(), _s: new Set(),
    });
    const signed = t.side === 'buy' ? t.usd : -t.usd;
    f.net7d += signed;
    f.trades7d++;
    f.perWrapper7d[t.mint] = (f.perWrapper7d[t.mint] ?? 0) + signed;
    f._w7.add(t.wallet);
    if (t.side === 'buy') {
      f.buy7d += t.usd;
      f._b.add(t.wallet);
    } else {
      f.sell7d += t.usd;
      f._s.add(t.wallet);
    }
    if (t.ts >= now - DAY) {
      f.net24h += signed;
      f._w24.add(t.wallet);
    }
  }
  const res: Record<string, FlowSummary> = {};
  for (const [u, { _w24, _w7, _b, _s, ...f }] of Object.entries(out)) {
    res[u] = { ...f, wallets24h: _w24.size, wallets7d: _w7.size, buyers7d: _b.size, sellers7d: _s.size };
  }
  return res;
}
