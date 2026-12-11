const MINUS = '−';

function ok(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** USD. Default compacts ($454.2M, $3.9k); `price` keeps cents (more digits under $10). */
export function fmtUsd(n: number | null | undefined, o: { signed?: boolean; price?: boolean } = {}): string {
  if (!ok(n)) return 'n/a';
  const a = Math.abs(n);
  const zero = !o.price && a < 0.5;
  const sign = zero ? '' : n < 0 ? MINUS : o.signed && n > 0 ? '+' : '';
  let body: string;
  if (o.price) body = a.toFixed(a < 10 ? 3 : 2);
  else if (a >= 1e9) body = `${(a / 1e9).toFixed(1)}B`;
  else if (a >= 1e6) body = `${(a / 1e6).toFixed(1)}M`;
  else if (a >= 1e3) body = `${(a / 1e3).toFixed(1)}k`;
  else body = a.toFixed(0);
  return `${sign}$${body}`;
}

export function fmtPct(n: number | null | undefined, o: { signed?: boolean; digits?: number } = {}): string {
  if (!ok(n)) return 'n/a';
  const sign = n < 0 ? MINUS : o.signed && n > 0 ? '+' : '';
  return `${sign}${Math.abs(n).toFixed(o.digits ?? 2)}%`;
}

export function fmtNum(n: number | null | undefined, digits = 0): string {
  if (!ok(n)) return 'n/a';
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function shortAddr(a: string): string {
  return a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

export function fmtTime(iso: string | number): string {
  const d = typeof iso === 'number' ? new Date(iso * 1000) : new Date(iso);
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function fmtDuration(sec: number | null | undefined): string {
  if (!ok(sec)) return 'n/a';
  if (sec < 3600) return `${Math.round(sec / 60)} min`;
  if (sec < 172800) return `${(sec / 3600).toFixed(1)} h`;
  return `${(sec / 86400).toFixed(1)} d`;
}

/** CoinGecko coin symbols are lowercase ("nvdax"); show the token's own casing ("NVDAx"). */
export function tokenSymbol(symbol: string, ticker: string): string {
  return symbol.toLowerCase().startsWith(ticker.toLowerCase()) ? ticker + symbol.slice(ticker.length) : symbol.toUpperCase();
}
