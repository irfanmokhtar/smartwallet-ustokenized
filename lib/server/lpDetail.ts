import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LpDetail } from '../snapshot-types';

let cached: { detail: LpDetail; loadedAt: number } | null = null;

/** data/snapshot/lp-detail.json (Raydium/Orca position histories), cached in memory for 60 s. Null if absent. */
export function getLpDetail(): LpDetail | null {
  if (cached && Date.now() - cached.loadedAt < 60_000) return cached.detail;
  try {
    const detail = JSON.parse(readFileSync(join(process.cwd(), 'data/snapshot/lp-detail.json'), 'utf8')) as LpDetail;
    cached = { detail, loadedAt: Date.now() };
    return detail;
  } catch {
    return null;
  }
}
