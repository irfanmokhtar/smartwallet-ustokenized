/** WCAG 2.x contrast helpers. Pure; used to guard the theme tokens in app/globals.css. */

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Not a #RRGGBB colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `--color-<name>: #hex;` declarations inside the `@theme { … }` block. */
export function readThemeTokens(css: string): Record<string, string> {
  const block = /@theme\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) out[m[1]] = m[2];
  return out;
}

/** Solid colour of `fg` at `alpha` opacity over `bg` (sRGB blend, as a `bg-x/10` tint renders). */
export function mixHex(fg: string, bg: string, alpha: number): string {
  const n = (h: string) => parseInt(h.slice(1), 16);
  const [f, b] = [n(fg), n(bg)];
  const ch = (shift: number) => Math.round(((f >> shift) & 255) * alpha + ((b >> shift) & 255) * (1 - alpha));
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
}
