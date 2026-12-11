import 'server-only';
import { NextResponse } from 'next/server';
import { clientIp, createLimiter } from '../rateLimit';

const MINUTE = 60_000;

/** Per-IP request limits for the public API routes, per function instance. */
const perIp = {
  wallet: createLimiter({ limit: 10, windowMs: MINUTE }),
  quote: createLimiter({ limit: 30, windowMs: MINUTE }),
  execute: createLimiter({ limit: 10, windowMs: MINUTE }),
};

/**
 * Cap on visitor-triggered CoinGecko-backed requests per instance, well below the
 * Analyst plan's 500 calls/min so the snapshot scripts keep headroom.
 */
const coingecko = createLimiter({ limit: 120, windowMs: MINUTE });

function tooMany(retryAfterSec: number, what: string) {
  return NextResponse.json(
    { error: `Too many ${what}. Try again in ${retryAfterSec} s.` },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  );
}

/** Returns a 429 response if the caller is over a limit, else null. */
export function rateLimit(req: Request, route: keyof typeof perIp, usesCoingecko: boolean): NextResponse | null {
  const ip = perIp[route].check(clientIp(req.headers));
  if (!ip.ok) return tooMany(ip.retryAfterSec, 'requests from this address');
  if (usesCoingecko) {
    const all = coingecko.check('all');
    if (!all.ok) return tooMany(all.retryAfterSec, 'live data requests right now');
  }
  return null;
}
