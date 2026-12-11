/** Relays a transaction the user signed in their own wallet to Jupiter /swap/v2/execute. */
import { NextResponse } from 'next/server';
import { jupExecute } from '@/lib/server/jupiter';
import { rateLimit } from '@/lib/server/limits';

export const maxDuration = 30;

export async function POST(req: Request) {
  const limited = rateLimit(req, 'execute', false);
  if (limited) return limited;
  let body: any = null;
  try {
    body = await req.json();
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  const signedTransaction = typeof body?.signedTransaction === 'string' ? body.signedTransaction : '';
  const requestId = typeof body?.requestId === 'string' ? body.requestId : '';
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(signedTransaction) || !/^[\w-]{8,64}$/.test(requestId))
    return NextResponse.json({ error: 'Missing or malformed signed transaction.' }, { status: 400 });
  try {
    const r = await jupExecute(signedTransaction, requestId);
    return NextResponse.json({ status: r.status ?? null, signature: r.signature ?? null, code: r.code ?? null, error: r.error ?? null });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Jupiter execute failed' }, { status: 502 });
  }
}
