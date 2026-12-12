import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio, mixHex, readThemeTokens } from './contrast';

describe('contrastRatio', () => {
  it('black on white is 21:1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
  });
  it('is symmetric', () => {
    expect(contrastRatio('#FFFFFF', '#0D1217')).toBeCloseTo(contrastRatio('#0D1217', '#FFFFFF'), 6);
  });
  it('Gecko Green on white is below 3:1, so it stays decoration only', () => {
    expect(contrastRatio('#4BCC00', '#FFFFFF')).toBeLessThan(3);
  });
});

describe('theme tokens', () => {
  const tokens = readThemeTokens(readFileSync('app/globals.css', 'utf8'));

  it('parses the brand tokens', () => {
    for (const k of ['paper', 'card', 'ink', 'engrave', 'gecko', 'gecko-soft']) expect(tokens[k], k).toMatch(/^#[0-9a-f]{6}$/i);
  });

  for (const fg of ['ink', 'mute', 'engrave', 'buy', 'sell', 'warn'])
    for (const bg of ['paper', 'card'])
      it(`${fg} text on ${bg} is at least 4.5:1`, () => {
        expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5);
      });

  // Status badges: text-x on bg-x/10 over the page or card (components/bits.tsx STATUS).
  for (const fg of ['buy', 'sell', 'warn', 'mute'])
    for (const bg of ['paper', 'card'])
      it(`${fg} badge text on its 10% tint over ${bg} is at least 4.5:1`, () => {
        expect(contrastRatio(tokens[fg], mixHex(tokens[fg], tokens[bg], 0.1))).toBeGreaterThanOrEqual(4.5);
      });
});

describe('mixHex', () => {
  it('alpha 0 is the background, 1 is the foreground', () => {
    expect(mixHex('#000000', '#FFFFFF', 0).toUpperCase()).toBe('#FFFFFF');
    expect(mixHex('#000000', '#FFFFFF', 1).toUpperCase()).toBe('#000000');
  });
});
