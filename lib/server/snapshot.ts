import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Snapshot } from '../snapshot-types';

let cached: { snap: Snapshot; loadedAt: number } | null = null;

/** Reads the committed snapshot from disk (cached in memory for 60 s). Null if absent. */
export function getSnapshot(): Snapshot | null {
  if (cached && Date.now() - cached.loadedAt < 60_000) return cached.snap;
  try {
    const snap = JSON.parse(readFileSync(join(process.cwd(), 'data/snapshot/latest.json'), 'utf8')) as Snapshot;
    cached = { snap, loadedAt: Date.now() };
    return snap;
  } catch {
    return null;
  }
}
