import { describe, expect, it } from 'vitest';
import { transferWindows } from './windows';

const DAY = 86400;
const SIZE = 30 * DAY;

describe('transferWindows', () => {
  const now = 1797056000; // 2026-12-12
  const w = transferWindows(now, 120);

  it('covers the whole lookback with aligned windows, newest first', () => {
    expect(w[0].to).toBe(now);
    expect(w.at(-1)!.from).toBeLessThanOrEqual(now - 120 * DAY);
    for (const x of w) expect(x.from % SIZE).toBe(0);
    for (let i = 1; i < w.length; i++) expect(w[i].to).toBe(w[i - 1].from - 1); // contiguous, no gaps
  });

  it('never exceeds the 30-day request limit', () => {
    for (const x of w) expect(x.to - x.from).toBeLessThan(SIZE);
  });

  it('marks only settled past windows final; the current one is not', () => {
    expect(w[0].final).toBe(false);
    expect(w.slice(1).every((x) => x.final)).toBe(true);
  });

  it('keeps the same bounds for a past window on the next day', () => {
    const tomorrow = transferWindows(now + DAY, 120);
    const past = w.find((x) => x.final)!;
    expect(tomorrow.find((x) => x.id === past.id)).toEqual(past);
  });

  it('a window that just ended stays non-final until the settle margin passes', () => {
    const boundary = Math.floor(now / SIZE) * SIZE; // start of the current window
    const justAfter = transferWindows(boundary + DAY, 120);
    expect(justAfter.find((x) => x.id === Math.floor(boundary / SIZE) - 1)!.final).toBe(false);
    const later = transferWindows(boundary + 3 * DAY, 120);
    expect(later.find((x) => x.id === Math.floor(boundary / SIZE) - 1)!.final).toBe(true);
  });
});
