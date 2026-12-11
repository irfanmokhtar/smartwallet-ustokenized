import type { Sourced } from '@/lib/types';
import { fmtTime } from '@/lib/format';

/**
 * A number with provenance. Hover/focus shows the endpoint and fetch time.
 * Missing values render "n/a" with the reason, never a placeholder that looks real.
 */
export function Src<T>({ s, fmt, className = '' }: { s: Sourced<T> | null | undefined; fmt: (v: T) => string; className?: string }) {
  if (!s) return <span className="na">n/a</span>;
  const where = `Source: ${s.source_endpoint}\nFetched: ${fmtTime(s.fetched_at)}`;
  if (s.value === null || s.value === undefined)
    return (
      <span className={`src na ${className}`} tabIndex={0} data-src={`${s.na_reason ?? 'Not available'}\n${where}`}>
        n/a
      </span>
    );
  return (
    <span className={`src ${className}`} tabIndex={0} data-src={where}>
      {fmt(s.value)}
    </span>
  );
}

/** For values computed in the page from sourced inputs. */
export function Calc({ text, how, className = '' }: { text: string; how: string; className?: string }) {
  return (
    <span className={`src ${className}`} tabIndex={0} data-src={how}>
      {text}
    </span>
  );
}
