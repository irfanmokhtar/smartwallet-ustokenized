/**
 * Guilloché band: the interlaced engraving on share certificates. Deterministic SVG:
 * phase-shifted sine strands whose amplitude is itself modulated, so they weave.
 */
export function Guilloche({ width = 1200, height = 96, strands = 14, className = '' }: { width?: number; height?: number; strands?: number; className?: string }) {
  const mid = height / 2;
  const paths: string[] = [];
  for (let s = 0; s < strands; s++) {
    const phase = (s / strands) * Math.PI * 2;
    let d = '';
    for (let x = 0; x <= width; x += 4) {
      const t = (x / width) * Math.PI * 2;
      const amp = (height * 0.42) * (0.55 + 0.45 * Math.sin(t * 3 + phase / 2));
      const y = mid + amp * Math.sin(t * 9 + phase) * Math.cos(t * 2 - phase / 3);
      d += `${x === 0 ? 'M' : 'L'}${x} ${y.toFixed(2)}`;
    }
    paths.push(d);
  }
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden className={className}>
      {paths.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
