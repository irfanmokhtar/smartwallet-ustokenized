/**
 * Solana RPC endpoint for the snapshot scripts (never imported by app code or client bundles).
 * HELIUS_API_KEY → Helius mainnet URL; else SNAPSHOT_RPC_URL (a full https URL); else the public RPC.
 * The URL can carry a key, so it is never printed: errors are passed through redactRpc first.
 */
const PUBLIC = 'https://api.mainnet-beta.solana.com';

export interface RpcEndpoint {
  url: string;
  /** Safe to print: provider name only. */
  label: string;
  keyed: boolean;
}

export function rpcEndpoint(env: Record<string, string | undefined> = process.env): RpcEndpoint {
  const helius = env.HELIUS_API_KEY?.trim();
  if (helius) return { url: `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(helius)}`, label: 'Helius', keyed: true };
  const custom = env.SNAPSHOT_RPC_URL?.trim();
  if (custom) {
    let u: URL;
    try {
      u = new URL(custom);
    } catch {
      throw new Error('SNAPSHOT_RPC_URL is not a URL (value not shown). Put a bare Helius key in HELIUS_API_KEY instead.');
    }
    if (u.protocol !== 'https:') throw new Error('SNAPSHOT_RPC_URL must be https (value not shown).');
    return { url: custom, label: u.hostname.includes('helius') ? 'Helius' : 'custom RPC', keyed: true };
  }
  return { url: PUBLIC, label: 'public mainnet RPC', keyed: false };
}

/** Replace the RPC URL and any key-looking query value in a message before it is logged or stored. */
export function redactRpc(message: string, ep: RpcEndpoint): string {
  let m = message.split(ep.url).join('[rpc]');
  m = m.replace(/(api[-_]?key=)[^&\s"']+/gi, '$1[hidden]');
  const key = ep.url.match(/api-key=([^&]+)/)?.[1];
  if (key) m = m.split(decodeURIComponent(key)).join('[hidden]').split(key).join('[hidden]');
  return m;
}
