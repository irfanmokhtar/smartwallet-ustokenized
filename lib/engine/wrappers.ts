const SUFFIX: Record<string, string> = {
  'xstocks-ecosystem': 'x',
  'ondo-tokenized-assets': 'on',
};

const NAMES: Record<string, string> = {
  'backpack-securities-ecosystem': 'Backpack',
  'xstocks-ecosystem': 'xStocks',
  'ondo-tokenized-assets': 'Ondo',
};

/**
 * Candidate underlying ticker from a wrapper symbol: Backpack uses the plain ticker,
 * xStocks appends "x", Ondo appends "on". The result is only a lookup key; the
 * snapshot confirms the match against /rwas/{id}?tokens=true before using it.
 */
export function candidateTicker(symbol: string, issuer: string): string {
  const s = symbol.toLowerCase();
  const suf = SUFFIX[issuer];
  return suf && s.length > suf.length && s.endsWith(suf) ? s.slice(0, -suf.length) : s;
}

export function issuerShortName(issuer: string): string {
  return NAMES[issuer] ?? issuer;
}
