import 'server-only';
export { cg, describeCgError, Coingecko } from '../coingecko';

/** Per-request options for visitor-triggered calls: fail fast so a route stays under its maxDuration (30 s). */
export const LIVE_REQUEST = { timeout: 8_000, maxRetries: 1 } as const;
