/**
 * Jupiter route plan → hops. In a `/swap/v2/order` routePlan each step's `bps` (or legacy `percent`)
 * is its share of the input to that hop, so a two-hop route such as NVDAx → SOL → USDC has two sets
 * of steps that each add up to 100%. Steps are grouped by their input→output mint pair, in route order.
 */
export interface RoutePlanStep {
  swapInfo?: { label?: string; inputMint?: string; outputMint?: string };
  bps?: number;
  percent?: number;
}

export interface RouteVenue {
  label: string;
  /** Share of this hop's input, in percent. */
  pct: number;
}

export function routeHops(plan: RoutePlanStep[] | null | undefined): RouteVenue[][] {
  const hops = new Map<string, RouteVenue[]>();
  for (const s of plan ?? []) {
    const key = `${s.swapInfo?.inputMint ?? '?'}>${s.swapInfo?.outputMint ?? '?'}`;
    const pct = typeof s.bps === 'number' ? s.bps / 100 : (s.percent ?? 0);
    const venue = { label: s.swapInfo?.label ?? 'unknown', pct: Math.round(pct * 100) / 100 };
    const hop = hops.get(key);
    if (hop) hop.push(venue);
    else hops.set(key, [venue]);
  }
  return [...hops.values()];
}

export function formatRoute(hops: RouteVenue[][]): string {
  if (!hops.length) return 'n/a';
  return hops.map((hop) => hop.map((v) => `${v.label} ${v.pct}%`).join(' + ')).join(' → ');
}
