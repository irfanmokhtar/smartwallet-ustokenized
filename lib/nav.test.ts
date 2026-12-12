import { describe, expect, it } from 'vitest';
import { NAV, navActive } from './nav';

describe('navActive', () => {
  it('Flows is active on home and stock pages only', () => {
    expect(navActive('/', '/')).toBe(true);
    expect(navActive('/stock/AAPLx', '/')).toBe(true);
    expect(navActive('/wallets', '/')).toBe(false);
  });
  it('Traders covers the list and single wallets', () => {
    expect(navActive('/wallets', '/wallets')).toBe(true);
    expect(navActive('/wallet/abc', '/wallets')).toBe(true);
  });
  it('LPs covers the list and single LPs, not wallets', () => {
    expect(navActive('/lp/x', '/lps')).toBe(true);
    expect(navActive('/lps', '/lps')).toBe(true);
    expect(navActive('/wallet/abc', '/lps')).toBe(false);
  });
  it('Method only matches itself', () => {
    expect(navActive('/method', '/method')).toBe(true);
    expect(navActive('/', '/method')).toBe(false);
  });
  it('exactly one item is active per known route', () => {
    for (const p of ['/', '/stock/X', '/wallets', '/wallet/a', '/lps', '/lp/b', '/method'])
      expect(NAV.filter((n) => navActive(p, n.href)).length, p).toBe(1);
  });
});
