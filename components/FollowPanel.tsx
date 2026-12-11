'use client';

import { useEffect, useState } from 'react';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { StandardConnect, type StandardConnectFeature } from '@wallet-standard/features';
import { SolanaSignTransaction, type SolanaSignTransactionFeature } from '@solana/wallet-standard-features';
import type { GuardResult } from '@/lib/engine/guard';
import { fmtDuration, fmtNum, fmtPct, fmtUsd, shortAddr, tokenSymbol } from '@/lib/format';

const CHAIN = 'solana:mainnet';

interface QuoteResponse {
  error?: string;
  symbol: string;
  side: 'buy' | 'sell';
  usd: number;
  reference: { price_usd: number | null; decimals: number; source_endpoint: string; fetched_at: string };
  quote: {
    requestId: string | null;
    inAmount: string | null;
    outAmount: string | null;
    minOutAmount: string | null;
    priceImpactPct: number | null;
    slippageBps: number;
    feeBps: number | null;
    route: { label: string; percent: number }[];
    errorMessage: string | null;
  };
  guard: GuardResult;
  transaction: string | null;
}

type Status = { kind: 'idle' } | { kind: 'busy'; what: string } | { kind: 'error'; msg: string } | { kind: 'done'; signature: string | null; status: string };

function usableWallets(): Wallet[] {
  return getWallets()
    .get()
    .filter((w) => w.chains.includes(CHAIN) && StandardConnect in w.features && SolanaSignTransaction in w.features);
}

const b64ToBytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
function bytesToB64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function FollowPanel({ ticker, wrappers, suggestedSide }: { ticker: string; wrappers: { mint: string; symbol: string; issuer: string }[]; suggestedSide: 'buy' | 'sell' }) {
  const [mint, setMint] = useState(wrappers[0]?.mint ?? '');
  const [side, setSide] = useState<'buy' | 'sell'>(suggestedSide);
  const [usd, setUsd] = useState(100);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);

  useEffect(() => {
    const refresh = () => setWallets(usableWallets());
    refresh();
    const api = getWallets();
    const offs = [api.on('register', refresh), api.on('unregister', refresh)];
    return () => offs.forEach((off) => off());
  }, []);

  const symbol = tokenSymbol(wrappers.find((w) => w.mint === mint)?.symbol ?? ticker, ticker);
  const busy = status.kind === 'busy';

  async function fetchQuote(taker?: string): Promise<QuoteResponse | null> {
    const qs = new URLSearchParams({ mint, side, usd: String(usd), ...(taker ? { taker } : {}) });
    const r = await fetch(`/api/quote?${qs}`, { cache: 'no-store' });
    const body = (await r.json()) as QuoteResponse;
    if (!r.ok || body.error) {
      setStatus({ kind: 'error', msg: body.error ?? `Quote failed (${r.status}).` });
      return null;
    }
    setQuote(body);
    return body;
  }

  async function check() {
    setStatus({ kind: 'busy', what: 'Checking price' });
    const q = await fetchQuote(account?.address);
    if (q) setStatus({ kind: 'idle' });
  }

  async function connect(w: Wallet) {
    try {
      setStatus({ kind: 'busy', what: `Connecting ${w.name}` });
      const { accounts } = await (w.features as StandardConnectFeature)[StandardConnect].connect();
      const acct = accounts.find((a) => a.chains.includes(CHAIN)) ?? accounts[0] ?? null;
      setWallet(w);
      setAccount(acct);
      setStatus(acct ? { kind: 'idle' } : { kind: 'error', msg: `${w.name} returned no Solana account.` });
    } catch (err) {
      setStatus({ kind: 'error', msg: err instanceof Error ? err.message : 'Connection was rejected.' });
    }
  }

  async function swap() {
    if (!wallet || !account) return;
    try {
      setStatus({ kind: 'busy', what: 'Getting a fresh quote' });
      const q = await fetchQuote(account.address);
      if (!q) return;
      if (!q.guard.pass) return setStatus({ kind: 'error', msg: 'Swap blocked: a price check failed. See the checks above.' });
      if (!q.transaction || !q.quote.requestId) return setStatus({ kind: 'error', msg: q.quote.errorMessage ?? 'Jupiter could not build a transaction for this wallet.' });
      setStatus({ kind: 'busy', what: `Approve in ${wallet.name}` });
      const [out] = await (wallet.features as SolanaSignTransactionFeature)[SolanaSignTransaction].signTransaction({ account, transaction: b64ToBytes(q.transaction), chain: CHAIN });
      setStatus({ kind: 'busy', what: 'Sending' });
      const r = await fetch('/api/execute', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedTransaction: bytesToB64(out.signedTransaction), requestId: q.quote.requestId }) });
      const body = await r.json();
      if (!r.ok || body.error) return setStatus({ kind: 'error', msg: body.error ?? `Send failed (${r.status}).` });
      setStatus({ kind: 'done', signature: body.signature, status: body.status });
    } catch (err) {
      setStatus({ kind: 'error', msg: err instanceof Error ? err.message : 'Signing was cancelled.' });
    }
  }

  const dec = quote?.reference.decimals ?? 0;
  const outAmt = quote?.quote.outAmount ? Number(quote.quote.outAmount) / 10 ** (quote.side === 'buy' ? dec : 6) : null;
  const minAmt = quote?.quote.minOutAmount ? Number(quote.quote.minOutAmount) / 10 ** (quote.side === 'buy' ? dec : 6) : null;
  const outSym = quote?.side === 'buy' ? tokenSymbol(quote.symbol, ticker) : 'USDC';

  return (
    <div className="panel p-5">
      <p className="eyebrow mb-1">Your wallet, your signature</p>
      <h2 className="font-display text-xl font-bold">Follow this move</h2>
      <p className="mt-1 text-sm text-mute">Proven wallets were net {suggestedSide === 'buy' ? 'buyers' : 'sellers'} of {ticker} this week. The swap only goes ahead if Jupiter&rsquo;s price matches CoinGecko&rsquo;s.</p>

      <fieldset className="mt-4">
        <legend className="text-xs text-mute">Token</legend>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {wrappers.map((w) => (
            <button key={w.mint} type="button" onClick={() => { setMint(w.mint); setQuote(null); }} aria-pressed={mint === w.mint} className={`rounded-full border px-3 py-1 text-sm ${mint === w.mint ? 'border-engrave bg-engrave text-card' : 'border-rule bg-card hover:border-engrave'}`}>
              {tokenSymbol(w.symbol, ticker)} <span className="opacity-70">{w.issuer}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <fieldset>
          <legend className="text-xs text-mute">Direction</legend>
          <div className="mt-1 grid grid-cols-2 rounded-lg border border-rule p-0.5 text-sm">
            {(['buy', 'sell'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => { setSide(s); setQuote(null); }} className={`rounded-md py-1 font-semibold capitalize ${side === s ? (s === 'buy' ? 'bg-buy text-card' : 'bg-sell text-card') : 'text-mute'}`}>{s}</button>
            ))}
          </div>
        </fieldset>
        <label className="text-xs text-mute">
          Amount (USD)
          <input type="number" min={1} max={10000} value={usd} onChange={(e) => { setUsd(Number(e.target.value)); setQuote(null); }} className="num mt-1 block w-full rounded-lg border border-rule bg-card px-2 py-1.5 text-base text-ink" />
        </label>
      </div>

      <button type="button" onClick={check} disabled={busy || !(usd >= 1 && usd <= 10000)} className="mt-4 w-full rounded-lg border border-engrave py-2 font-semibold text-engrave hover:bg-engrave/5 disabled:opacity-50">
        Check price
      </button>

      {quote && (
        <div className="mt-4 space-y-3 text-sm">
          <ul className="space-y-1.5">
            {quote.guard.checks.map((c) => (
              <li key={c.key} className="flex items-start gap-2">
                <span aria-hidden className={`mt-0.5 font-mono text-xs font-bold ${c.pass ? 'text-buy' : c.blocking ? 'text-sell' : 'text-warn'}`}>{c.pass ? 'PASS' : c.blocking ? 'FAIL' : 'WARN'}</span>
                <span>
                  <span className="font-medium">{c.label}</span>{' '}
                  <span className="num text-xs text-mute">{c.unit === '%' ? fmtPct(c.value) : c.value !== null && c.value < 120 ? `${fmtNum(c.value)}s` : fmtDuration(c.value)} / limit {c.unit === '%' ? fmtPct(c.limit) : fmtDuration(c.limit)}</span>
                  <span className="block text-xs text-mute">{c.explain}</span>
                </span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-paper p-3 text-xs">
            <dt className="text-mute">You {quote.side === 'buy' ? 'pay' : 'sell'}</dt><dd className="num text-right">{quote.side === 'buy' ? `${fmtNum(quote.usd, 2)} USDC` : `~${fmtUsd(quote.usd)} of ${tokenSymbol(quote.symbol, ticker)}`}</dd>
            <dt className="text-mute">You get (quoted)</dt><dd className="num text-right">{outAmt === null ? 'n/a' : `${fmtNum(outAmt, quote.side === 'buy' ? 6 : 2)} ${outSym}`}</dd>
            <dt className="text-mute">Minimum after slippage</dt><dd className="num text-right">{minAmt === null ? 'n/a' : `${fmtNum(minAmt, quote.side === 'buy' ? 6 : 2)} ${outSym}`}</dd>
            <dt className="text-mute">Price: quote / CoinGecko</dt><dd className="num text-right">{fmtUsd(quote.guard.impliedPriceUsd, { price: true })} / {fmtUsd(quote.reference.price_usd, { price: true })}</dd>
            <dt className="text-mute">Route</dt><dd className="text-right">{quote.quote.route.map((r) => `${r.label} ${r.percent}%`).join(', ') || 'n/a'}</dd>
            <dt className="text-mute">Fee · max slippage</dt><dd className="num text-right">{quote.quote.feeBps ?? 'n/a'} bps · {quote.quote.slippageBps} bps</dd>
          </dl>
          <p className="text-[11px] text-mute">Quote: Jupiter /swap/v2/order. Reference: CoinGecko {quote.reference.source_endpoint}, fetched {quote.reference.fetched_at.slice(11, 19)} UTC.</p>
        </div>
      )}

      <div className="mt-4 border-t border-rule pt-4">
        {account && wallet ? (
          <>
            <p className="text-xs text-mute">Connected: <span className="num text-ink">{shortAddr(account.address)}</span> ({wallet.name})</p>
            <button type="button" onClick={swap} disabled={busy || !(usd >= 1 && usd <= 10000)} className={`mt-2 w-full rounded-lg py-2.5 font-semibold text-card disabled:opacity-50 ${side === 'buy' ? 'bg-buy' : 'bg-sell'}`}>
              {side === 'buy' ? `Swap ${fmtNum(usd)} USDC for ${symbol}` : `Swap ~${fmtUsd(usd)} of ${symbol} for USDC`}
            </button>
            <p className="mt-2 text-[11px] text-mute">Gets a fresh quote, re-runs every check, then asks {wallet.name} to approve. Nothing is sent without your approval.</p>
          </>
        ) : wallets.length ? (
          <div className="flex flex-wrap gap-2">
            {wallets.map((w) => (
              <button key={w.name} type="button" onClick={() => connect(w)} disabled={busy} className="flex items-center gap-2 rounded-lg border border-rule bg-card px-3 py-1.5 text-sm hover:border-engrave">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.icon} alt="" width={16} height={16} /> Connect {w.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-mute"><span className="font-semibold text-ink">Demo mode.</span> No Solana wallet found in this browser. You can check live quotes and the price checks; install Phantom, Solflare or Backpack to swap.</p>
        )}
      </div>

      <div aria-live="polite" className="mt-3 text-sm">
        {status.kind === 'busy' && <p className="text-mute">{status.what}…</p>}
        {status.kind === 'error' && <p className="text-sell">{status.msg}</p>}
        {status.kind === 'done' && (
          <p className={status.status === 'Success' ? 'text-buy' : 'text-sell'}>
            {status.status === 'Success' ? 'Swapped.' : `Swap ${status.status?.toLowerCase() ?? 'failed'}.`}{' '}
            {status.signature && <a href={`https://solscan.io/tx/${status.signature}`} target="_blank" rel="noreferrer">View transaction</a>}
          </p>
        )}
      </div>
    </div>
  );
}
