import 'server-only';

/** Jupiter Swap API v2 (Meta-Aggregator). Keyless works at low rate; JUPITER_API_KEY (optional) raises limits. */
export const JUP_BASE = 'https://api.jup.ag/swap/v2';
export const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function headers(json = false): HeadersInit {
  const h: Record<string, string> = { accept: 'application/json' };
  if (json) h['content-type'] = 'application/json';
  if (process.env.JUPITER_API_KEY) h['x-api-key'] = process.env.JUPITER_API_KEY;
  return h;
}

async function readJson(r: Response): Promise<Record<string, any>> {
  try {
    return (await r.json()) as Record<string, any>;
  } catch (err) {
    if (err instanceof SyntaxError) return {};
    throw err;
  }
}

export async function jupOrder(params: Record<string, string>) {
  const r = await fetch(`${JUP_BASE}/order?${new URLSearchParams(params)}`, { headers: headers(), cache: 'no-store', signal: AbortSignal.timeout(10_000) });
  const body = await readJson(r);
  if (!r.ok) throw new Error(`Jupiter /order ${r.status}: ${body.error ?? 'request failed'}`);
  return body;
}

export async function jupExecute(signedTransaction: string, requestId: string) {
  const r = await fetch(`${JUP_BASE}/execute`, {
    method: 'POST',
    headers: headers(true),
    body: JSON.stringify({ signedTransaction, requestId }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const body = await readJson(r);
  if (!r.ok) throw new Error(`Jupiter /execute ${r.status}: ${body.error ?? 'request failed'}`);
  return body;
}
