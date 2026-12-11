/**
 * One shared CoinGecko client. Key comes from env and never leaves the server.
 * Next.js code must import from `lib/server/coingecko.ts` (adds `server-only`);
 * Node scripts import this file directly.
 */
import Coingecko from '@coingecko/coingecko-typescript';

let client: Coingecko | null = null;

export function cg(): Coingecko {
  if (client) return client;
  const key = process.env.COINGECKO_PRO_API_KEY;
  if (!key) throw new Error('COINGECKO_PRO_API_KEY is not set (put it in .env.local)');
  const environment = (process.env.COINGECKO_ENVIRONMENT ?? 'pro') as 'pro' | 'demo';
  client =
    environment === 'pro'
      ? new Coingecko({ proAPIKey: key, environment: 'pro', maxRetries: 3 })
      : new Coingecko({ demoAPIKey: key, environment: 'demo', maxRetries: 3 });
  return client;
}

/** Describe an SDK error without leaking request headers. */
export function describeCgError(err: unknown): { status: number | string; message: string } {
  if (err instanceof Coingecko.RateLimitError) return { status: 429, message: 'rate limited' };
  if (err instanceof Coingecko.NotFoundError) return { status: 404, message: 'not found' };
  if (err instanceof Coingecko.APIError) return { status: err.status ?? 'api-error', message: String(err.message).slice(0, 300) };
  return { status: 'error', message: String((err as Error)?.message ?? err).slice(0, 300) };
}

export { Coingecko };
