/** Read/write data/snapshot/lp-detail.json from the snapshot scripts (Node only, not app code). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { LpDetail, Snapshot } from './snapshot-types';

export const LP_DETAIL_PATH = 'data/snapshot/lp-detail.json';

/** Current detail file; migrates the two fields out of an older latest.json that still holds them. */
export function readLpDetail(snap?: Snapshot): LpDetail {
  const base: LpDetail = existsSync(LP_DETAIL_PATH) ? JSON.parse(readFileSync(LP_DETAIL_PATH, 'utf8')) : { generated_at: '', lp_sources: {}, clmm_positions: {} };
  const legacy = snap as (Snapshot & Partial<Pick<LpDetail, 'lp_sources' | 'clmm_positions'>>) | undefined;
  if (legacy?.lp_sources) base.lp_sources = { ...legacy.lp_sources, ...base.lp_sources };
  if (legacy?.clmm_positions) base.clmm_positions = { ...legacy.clmm_positions, ...base.clmm_positions };
  return base;
}

/** Writes the detail file and strips the legacy copies from the snapshot object (caller writes latest.json). */
export function writeLpDetail(detail: LpDetail, snap: Snapshot) {
  writeFileSync(LP_DETAIL_PATH, JSON.stringify({ ...detail, generated_at: new Date().toISOString() }));
  delete (snap as any).lp_sources;
  delete (snap as any).clmm_positions;
}
