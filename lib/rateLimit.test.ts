import { describe, expect, it } from 'vitest';
import { clientIp, createLimiter } from './rateLimit';

describe('createLimiter', () => {
  it('allows up to the limit within one window, then blocks with a retry time', () => {
    const lim = createLimiter({ limit: 2, windowMs: 60_000 });
    expect(lim.check('a', 0).ok).toBe(true);
    expect(lim.check('a', 1_000).ok).toBe(true);
    const r = lim.check('a', 2_000);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBe(58);
  });

  it('counts keys separately', () => {
    const lim = createLimiter({ limit: 1, windowMs: 60_000 });
    expect(lim.check('a', 0).ok).toBe(true);
    expect(lim.check('b', 0).ok).toBe(true);
    expect(lim.check('a', 0).ok).toBe(false);
  });

  it('resets after the window passes', () => {
    const lim = createLimiter({ limit: 1, windowMs: 60_000 });
    expect(lim.check('a', 0).ok).toBe(true);
    expect(lim.check('a', 59_999).ok).toBe(false);
    expect(lim.check('a', 60_000).ok).toBe(true);
  });

  it('drops expired keys once it holds more than maxKeys', () => {
    const lim = createLimiter({ limit: 1, windowMs: 1_000, maxKeys: 2 });
    lim.check('a', 0);
    lim.check('b', 0);
    lim.check('c', 5_000);
    expect(lim.size()).toBe(1);
  });
});

describe('clientIp', () => {
  it('takes the first x-forwarded-for entry', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('1.2.3.4');
  });
  it('falls back to x-real-ip, then a shared bucket', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '5.6.7.8' }))).toBe('5.6.7.8');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});
