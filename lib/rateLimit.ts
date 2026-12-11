/**
 * Fixed-window rate limiter kept in memory. On Vercel each function instance has its own
 * memory, so this is a best-effort guard for the CoinGecko quota, not a hard global cap.
 */
export type LimitResult = { ok: boolean; retryAfterSec: number };

export function createLimiter(opts: { limit: number; windowMs: number; maxKeys?: number }) {
  const maxKeys = opts.maxKeys ?? 5_000;
  const hits = new Map<string, { start: number; count: number }>();

  function prune(now: number) {
    for (const [k, v] of hits) if (now - v.start >= opts.windowMs) hits.delete(k);
  }

  return {
    check(key: string, now = Date.now()): LimitResult {
      let h = hits.get(key);
      if (!h || now - h.start >= opts.windowMs) {
        if (!h && hits.size >= maxKeys) prune(now);
        h = { start: now, count: 0 };
        hits.set(key, h);
      }
      if (h.count >= opts.limit) return { ok: false, retryAfterSec: Math.ceil((h.start + opts.windowMs - now) / 1000) };
      h.count++;
      return { ok: true, retryAfterSec: 0 };
    },
    size: () => hits.size,
  };
}

/** Caller IP from proxy headers (Vercel sets x-forwarded-for). Unknown callers share one bucket. */
export function clientIp(h: Headers): string {
  const fwd = h.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || h.get('x-real-ip')?.trim() || 'unknown';
}
