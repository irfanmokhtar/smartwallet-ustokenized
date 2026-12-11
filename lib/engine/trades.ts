import type { StockTrade } from '../types';

type Raw = Record<string, any>;
const EPS = 1e-12;

/**
 * Split a CoinGecko wallet/pool trade (`attributes`) into tokenized-stock legs.
 * `underlying` maps wrapper mint → underlying id; trades touching no wrapper return [].
 * Swaps between two wrappers of the same underlying are marked `wrapper_swap`.
 */
export function normalizeTrade(a: Raw, underlying: Map<string, string>): StockTrade[] {
  if (a.is_anomalous) return [];
  const from: string = a.from_token_address;
  const to: string = a.to_token_address;
  const fromU = underlying.get(from);
  const toU = underlying.get(to);
  if (!fromU && !toU) return [];
  const wrapper_swap = !!fromU && fromU === toU;
  const base = {
    ts: Date.parse(a.block_timestamp) / 1000,
    usd: Number(a.volume_in_usd ?? 0),
    pool: a.pool_address,
    dex: a.pool_dex,
    tx: a.tx_hash,
    wrapper_swap,
  };
  const legs: StockTrade[] = [];
  if (fromU) legs.push({ ...base, side: 'sell', mint: from, qty: Number(a.from_token_amount), price_usd: Number(a.price_from_in_usd) });
  if (toU) legs.push({ ...base, side: 'buy', mint: to, qty: Number(a.to_token_amount), price_usd: Number(a.price_to_in_usd) });
  return legs;
}

export interface Lot {
  qty: number;
  buy_ts: number;
  sell_ts: number;
  buy_price: number;
  sell_price: number;
}

/** FIFO-match sells against earlier buys of one token. Sells with no prior buy are unmatched. */
export function fifoLots(trades: StockTrade[]): { closed: Lot[]; unmatchedSellQty: number; openQty: number } {
  const sorted = [...trades].sort((a, b) => a.ts - b.ts);
  const open: { qty: number; ts: number; price: number }[] = [];
  const closed: Lot[] = [];
  let unmatchedSellQty = 0;
  for (const t of sorted) {
    if (t.side === 'buy') {
      open.push({ qty: t.qty, ts: t.ts, price: t.price_usd });
      continue;
    }
    let left = t.qty;
    while (left > EPS && open.length) {
      const b = open[0];
      const q = Math.min(left, b.qty);
      closed.push({ qty: q, buy_ts: b.ts, sell_ts: t.ts, buy_price: b.price, sell_price: t.price_usd });
      b.qty -= q;
      left -= q;
      if (b.qty <= EPS) open.shift();
    }
    if (left > EPS) unmatchedSellQty += left;
  }
  return { closed, unmatchedSellQty, openQty: open.reduce((s, b) => s + b.qty, 0) };
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function medianHoldSeconds(lots: Lot[]): number | null {
  return median(lots.map((l) => l.sell_ts - l.buy_ts));
}

export function profitableLotShare(lots: Lot[]): number | null {
  if (!lots.length) return null;
  return lots.filter((l) => l.sell_price > l.buy_price).length / lots.length;
}

export function activeSpanDays(trades: { ts: number }[]): number | null {
  if (!trades.length) return null;
  const ts = trades.map((t) => t.ts);
  return (Math.max(...ts) - Math.min(...ts)) / 86400;
}

export function tradesPerActiveDay(trades: { ts: number }[]): number | null {
  if (!trades.length) return null;
  const days = new Set(trades.map((t) => Math.floor(t.ts / 86400)));
  return trades.length / days.size;
}

/**
 * One transaction can fill across several pools; CoinGecko reports each fill as a trade.
 * Merge fills with the same (tx, mint, side) into one trade at the volume-weighted price.
 */
export function mergeFills(trades: StockTrade[]): StockTrade[] {
  const by = new Map<string, StockTrade>();
  for (const t of trades) {
    const k = `${t.tx}|${t.mint}|${t.side}`;
    const m = by.get(k);
    if (!m) by.set(k, { ...t });
    else {
      m.usd += t.usd;
      m.qty += t.qty;
      m.price_usd = m.qty > 0 ? m.usd / m.qty : m.price_usd;
    }
  }
  return [...by.values()];
}
