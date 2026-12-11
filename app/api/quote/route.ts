/**
 * Guarded follow quote. Only stock mints from the snapshot are accepted.
 * 1. CoinGecko onchain token price + decimals (reference, cached 20 s)
 * 2. Jupiter /swap/v2/order for USDC <-> stock
 * 3. evaluateGuard(): if any blocking check fails, the transaction is withheld.
 */
import { NextResponse } from 'next/server';
import { cg, Coingecko, describeCgError, LIVE_REQUEST } from '@/lib/server/coingecko';
import { getSnapshot } from '@/lib/server/snapshot';
import { jupOrder, USDC_MINT } from '@/lib/server/jupiter';
import { evaluateGuard } from '@/lib/engine/guard';
import { GUARD } from '@/config/filters';
import { rateLimit } from '@/lib/server/limits';

export const maxDuration = 30;

const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_USD = 10_000;
const refCache = new Map<string, { price: number | null; decimals: number; fetchedAt: number }>();

async function reference(mint: string) {
  const hit = refCache.get(mint);
  if (hit && Date.now() - hit.fetchedAt < 20_000) return hit;
  const r: any = await cg().onchain.networks.tokens.getAddress(mint, { network: 'solana' } as never, LIVE_REQUEST);
  const a = r?.data?.attributes ?? {};
  const v = { price: a.price_usd == null ? null : Number(a.price_usd), decimals: Number(a.decimals), fetchedAt: Date.now() };
  refCache.set(mint, v);
  return v;
}

export async function GET(req: Request) {
  const limited = rateLimit(req, 'quote', true);
  if (limited) return limited;
  const q = new URL(req.url).searchParams;
  const mint = q.get('mint') ?? '';
  const side = q.get('side') === 'sell' ? 'sell' : 'buy';
  const usd = Number(q.get('usd'));
  const taker = q.get('taker');

  const snap = getSnapshot();
  if (!snap) return NextResponse.json({ error: 'Snapshot missing. Run npm run snapshot.' }, { status: 503 });
  const wrapper = snap.stocks
    .flatMap((s) => s.wrappers.map((w) => ({ ...w, ticker: s.ticker })))
    .find((w) => w.mint === mint);
  if (!wrapper) return NextResponse.json({ error: 'Unknown token. Only tokenized stocks tracked by this app can be quoted.' }, { status: 400 });
  if (!(usd >= 1 && usd <= MAX_USD)) return NextResponse.json({ error: `Amount must be between $1 and $${MAX_USD.toLocaleString('en-US')}.` }, { status: 400 });
  if (taker && !SOLANA_ADDRESS.test(taker)) return NextResponse.json({ error: 'Invalid wallet address.' }, { status: 400 });

  let ref;
  try {
    ref = await reference(mint);
  } catch (err) {
    if (err instanceof Coingecko.APIError) return NextResponse.json({ error: `CoinGecko price unavailable: ${describeCgError(err).message}` }, { status: 502 });
    throw err;
  }
  if (!Number.isFinite(ref.decimals)) return NextResponse.json({ error: 'CoinGecko did not report token decimals.' }, { status: 502 });

  let amount: string | null = null;
  if (side === 'buy') amount = String(Math.floor(usd * 1e6));
  else if (ref.price) amount = String(Math.floor((usd / ref.price) * 10 ** ref.decimals));
  if (!amount) return NextResponse.json({ error: 'No CoinGecko price, so the sell size cannot be computed.' }, { status: 502 });

  const slippageBps = Math.round(GUARD.maxSlippagePct * 100);
  let order: Record<string, any>;
  try {
    order = await jupOrder({
      inputMint: side === 'buy' ? USDC_MINT : mint,
      outputMint: side === 'buy' ? mint : USDC_MINT,
      amount,
      slippageBps: String(slippageBps),
      ...(taker ? { taker } : {}),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Jupiter request failed' }, { status: 502 });
  }

  const guard = evaluateGuard({
    side,
    inAmount: String(order.inAmount ?? '0'),
    outAmount: String(order.outAmount ?? '0'),
    stockDecimals: ref.decimals,
    referencePriceUsd: ref.price,
    referencePriceAgeSec: (Date.now() - ref.fetchedAt) / 1000,
    priceImpactPct: order.priceImpact == null ? null : Number(order.priceImpact),
    snapshotAgeSec: (Date.now() - Date.parse(snap.generated_at)) / 1000,
  });

  return NextResponse.json({
    mint,
    symbol: wrapper.symbol,
    ticker: wrapper.ticker,
    side,
    usd,
    reference: {
      price_usd: ref.price,
      decimals: ref.decimals,
      source_endpoint: '/onchain/networks/solana/tokens/{address}',
      fetched_at: new Date(ref.fetchedAt).toISOString(),
    },
    quote: {
      source_endpoint: 'https://api.jup.ag/swap/v2/order',
      fetched_at: new Date().toISOString(),
      requestId: order.requestId ?? null,
      inAmount: order.inAmount ?? null,
      outAmount: order.outAmount ?? null,
      minOutAmount: order.otherAmountThreshold ?? null,
      priceImpactPct: order.priceImpact ?? null,
      slippageBps: order.slippageBps ?? slippageBps,
      feeBps: order.feeBps ?? null,
      router: order.router ?? null,
      route: (order.routePlan ?? []).map((r: any) => ({ label: r.swapInfo?.label, percent: r.percent })),
      errorMessage: order.errorMessage ?? null,
    },
    guard,
    // Withheld unless every blocking check passes and a wallet was given.
    transaction: guard.pass && taker && order.transaction ? order.transaction : null,
  });
}
