/**
 * Fixed time windows for CoinGecko wallet transfers (max 30 days per request).
 * Windows are aligned to multiples of `sizeDays` since the UNIX epoch, so the same window has the same
 * bounds on every run: once it is in the past (plus a settle margin for indexing lag) its transfers
 * cannot change and can be cached for good. Only the newest window or two are fetched again each day.
 */
export interface TimeWindow {
  /** Window number since the epoch; stable across runs. */
  id: number;
  /** UNIX seconds, inclusive. */
  from: number;
  /** UNIX seconds, inclusive; capped at now for the current window. */
  to: number;
  /** True when the whole window ended at least `settleSec` before now. */
  final: boolean;
}

export function transferWindows(nowTs: number, lookbackDays: number, sizeDays = 30, settleSec = 2 * 86400): TimeWindow[] {
  const size = sizeDays * 86400;
  const since = nowTs - lookbackDays * 86400;
  const out: TimeWindow[] = [];
  for (let id = Math.floor(nowTs / size); id * size + size - 1 >= since; id--) {
    const end = id * size + size - 1;
    out.push({ id, from: id * size, to: Math.min(end, nowTs), final: end <= nowTs - settleSec });
  }
  return out;
}
