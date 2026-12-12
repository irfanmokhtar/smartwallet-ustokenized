import { describe, expect, it } from 'vitest';
import { tipOffset } from './tipAlign';

// Visible box 20..355 (375px phone, 20px padding).
const box = { left: 20, right: 355 };

describe('tipOffset (px to move the tooltip left of its anchor, as a negative number)', () => {
  it('is 0 when the tooltip fits opening rightwards', () => {
    expect(tipOffset({ left: 30 }, 320, box)).toBe(0);
  });
  it('shifts left just enough to end at the box edge', () => {
    expect(tipOffset({ left: 211 }, 320, box)).toBe(355 - 320 - 211); // -176 → spans 35..355
  });
  it('never shifts past the box left edge when the tooltip is wider than the box', () => {
    expect(tipOffset({ left: 211 }, 400, box)).toBe(20 - 211); // starts at 20, the overflow goes right
  });
  it('never shifts rightwards', () => {
    expect(tipOffset({ left: 5 }, 100, box)).toBe(0);
  });
});
