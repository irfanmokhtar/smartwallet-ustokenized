/**
 * Recomputes the luck test, out-of-sample check and verdicts from data already in the snapshot
 * (stored lots + follow trades). No API calls; use after changing EVIDENCE in config/filters.ts.
 *   npm run evidence
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { applyEvidence } from '../lib/walletEvidence';
import type { Snapshot } from '../lib/snapshot-types';

const PATH = 'data/snapshot/latest.json';
const snap = JSON.parse(readFileSync(PATH, 'utf8')) as Snapshot;
if (!Object.values(snap.wallets).some((w) => w.lots)) {
  console.error('no lots in snapshot: rebuild with npm run snapshot');
  process.exit(1);
}
applyEvidence(snap);
writeFileSync(PATH, JSON.stringify(snap));
const s = snap.evidence_summary!;
console.log(`verdicts: ${s.verdicts.tail} tail, ${s.verdicts.fade} fade, ${s.verdicts.no_edge} no edge after costs, ${s.verdicts.insufficient} not enough evidence`);
console.log(`group: ${s.group ? `${s.group.label} — ${s.group.reason}` : "n/a"}`);
console.log(`out of sample: ${s.oos.stayed_profitable} of ${s.oos.profitable_first} wallets profitable in the earlier period stayed profitable (of ${s.oos.wallets} with both periods)`);
