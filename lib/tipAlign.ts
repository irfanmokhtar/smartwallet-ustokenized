/**
 * Horizontal offset (px, ≤ 0) for a source tooltip that opens rightwards from its anchor's left edge,
 * so it stays inside `box`: shift left just enough to end at box.right, but never start before box.left.
 */
export function tipOffset(anchor: { left: number }, tipWidth: number, box: { left: number; right: number }): number {
  const fitRight = Math.min(0, box.right - tipWidth - anchor.left);
  return Math.max(fitRight, Math.min(0, box.left - anchor.left));
}
