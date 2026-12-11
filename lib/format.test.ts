import { describe, expect, it } from 'vitest';
import { fmtDuration, fmtPct, fmtUsd, shortAddr, tokenSymbol } from './format';

describe('fmtUsd', () => {
  it('compacts large values and keeps sign', () => {
    expect(fmtUsd(454_151_485)).toBe('$454.2M');
    expect(fmtUsd(-3_921)).toBe('−$3.9k');
    expect(fmtUsd(55_824, { signed: true })).toBe('+$55.8k');
  });
  it('never shows a signed zero', () => {
    expect(fmtUsd(-0.06)).toBe('$0');
    expect(fmtUsd(0.2, { signed: true })).toBe('$0');
  });
  it('shows cents for prices', () => {
    expect(fmtUsd(126.6088, { price: true })).toBe('$126.61');
    expect(fmtUsd(3.4123, { price: true })).toBe('$3.412');
  });
  it('is n/a for null or non-finite', () => {
    expect(fmtUsd(null)).toBe('n/a');
    expect(fmtUsd(Number.NaN)).toBe('n/a');
  });
});

describe('fmtPct', () => {
  it('signs and rounds percentages', () => {
    expect(fmtPct(-1.7412)).toBe('−1.74%');
    expect(fmtPct(0.5, { signed: true })).toBe('+0.50%');
    expect(fmtPct(null)).toBe('n/a');
  });
});

describe('shortAddr', () => {
  it('keeps first and last 4 characters', () => {
    expect(shortAddr('BsDpEqRBxxxxxxxxxxxxxxxxxxxxxxxxxxxx9kQz')).toBe('BsDp…9kQz');
  });
});

describe('tokenSymbol', () => {
  it('restores the issuer suffix case on CoinGecko lowercase symbols', () => {
    expect(tokenSymbol('nvdax', 'NVDA')).toBe('NVDAx');
    expect(tokenSymbol('nvdaon', 'NVDA')).toBe('NVDAon');
    expect(tokenSymbol('nvda', 'NVDA')).toBe('NVDA');
  });
  it('uppercases symbols that do not start with the ticker', () => {
    expect(tokenSymbol('spcx', 'SPACEX')).toBe('SPCX');
  });
});

describe('fmtDuration', () => {
  it('uses minutes under an hour and hours under a day', () => {
    expect(fmtDuration(1060)).toBe('18 min');
    expect(fmtDuration(90_000)).toBe('25.0 h');
  });
});
