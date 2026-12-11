/**
 * One-off fix for snapshots built before mergeFills: follow-cost counted each pool fill of a
 * transaction as a separate trade. Merges fills (same tx, mint, side) at the volume-weighted
 * price and recomputes per-delay stats from the stored entry prices. No API calls.
 *   npx tsx scripts/recompute-follow.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { mergeFills } from '../lib/engine/trades';
import { followStatsFromEntries } from '../lib/engine/followCost';
import { FOLLOW } from '../config/filters';
import type { Snapshot } from '../lib/snapshot-types';

const PATH = 'data/snapshot/latest.json';
const NOTE = 'follow-cost: multi-pool fills of one transaction merged into one trade (scripts/recompute-follow.ts)';
const snap = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
if (snap.notes.includes(NOTE)) {
  console.log('already applied');
  process.exit(0);
}

let before = 0;
let after = 0;
for (const w of Object.values(snap.wallets)) {
  if (!w.follow) continue;
  const fills = w.follow.trades;
  before += fills.length;
  const merged = mergeFills(
    fills.map((t) => ({ ts: t.ts, side: t.side, mint: t.mint, qty: t.usd / t.leader_price, price_usd: t.leader_price, usd: t.usd, pool: '', dex: '', tx: t.tx, wrapper_swap: false })),
  );
  const trades = merged.map((m) => {
    const legs = fills.filter((t) => t.tx === m.tx && t.mint === m.mint && t.side === m.side);
    const first = legs[0];
    for (const l of legs) {
      if (l.ts !== first.ts || JSON.stringify(l.entries) !== JSON.stringify(first.entries) || l.now_price !== first.now_price)
        throw new Error(`fills of ${m.tx} disagree on time or entry prices`);
    }
    return { ...first, leader_price: m.price_usd, usd: m.usd };
  });
  after += trades.length;
  w.follow = { ...w.follow, trades, stats_by_delay: followStatsFromEntries(trades, FOLLOW.delaysMin, w.follow.default_size_usd) };
}
snap.notes.push(NOTE);
writeFileSync(PATH, JSON.stringify(snap));
console.log(`follow trades: ${before} fills -> ${after} trades`);
