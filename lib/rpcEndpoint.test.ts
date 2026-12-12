import { describe, expect, it } from 'vitest';
import { redactRpc, rpcEndpoint } from './rpcEndpoint';

const FAKE = '00000000-1111-2222-3333-444444444444';

describe('rpcEndpoint', () => {
  it('builds the Helius URL from HELIUS_API_KEY', () => {
    const ep = rpcEndpoint({ HELIUS_API_KEY: FAKE });
    expect(ep).toMatchObject({ label: 'Helius', keyed: true });
    expect(ep.url).toBe(`https://mainnet.helius-rpc.com/?api-key=${FAKE}`);
  });
  it('rejects a bare key in SNAPSHOT_RPC_URL without echoing it', () => {
    expect(() => rpcEndpoint({ SNAPSHOT_RPC_URL: FAKE })).toThrowError(/value not shown/);
    try {
      rpcEndpoint({ SNAPSHOT_RPC_URL: FAKE });
    } catch (e) {
      expect(String(e)).not.toContain(FAKE);
    }
  });
  it('falls back to the public RPC', () => {
    expect(rpcEndpoint({})).toMatchObject({ url: 'https://api.mainnet-beta.solana.com', keyed: false });
  });
});

describe('redactRpc', () => {
  it('removes the URL and the key from error text', () => {
    const ep = rpcEndpoint({ HELIUS_API_KEY: FAKE });
    const out = redactRpc(`TypeError: fetch failed for ${ep.url} (key ${FAKE})`, ep);
    expect(out).not.toContain(FAKE);
    expect(out).toContain('[rpc]');
  });
});
