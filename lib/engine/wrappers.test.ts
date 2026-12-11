import { describe, expect, it } from 'vitest';
import { candidateTicker, issuerShortName } from './wrappers';

describe('candidateTicker', () => {
  it('keeps Backpack Securities symbols as the plain ticker', () => {
    expect(candidateTicker('mu', 'backpack-securities-ecosystem')).toBe('mu');
  });
  it('strips the xStocks "x" suffix', () => {
    expect(candidateTicker('nvdax', 'xstocks-ecosystem')).toBe('nvda');
    expect(candidateTicker('SPCXx', 'xstocks-ecosystem')).toBe('spcx');
  });
  it('strips the Ondo "on" suffix', () => {
    expect(candidateTicker('googlon', 'ondo-tokenized-assets')).toBe('googl');
  });
  it('leaves a symbol alone when the issuer suffix is missing', () => {
    expect(candidateTicker('abc', 'xstocks-ecosystem')).toBe('abc');
  });
});

describe('issuerShortName', () => {
  it('maps issuer ids to display names', () => {
    expect(issuerShortName('backpack-securities-ecosystem')).toBe('Backpack');
    expect(issuerShortName('xstocks-ecosystem')).toBe('xStocks');
    expect(issuerShortName('ondo-tokenized-assets')).toBe('Ondo');
    expect(issuerShortName('other')).toBe('other');
  });
});
