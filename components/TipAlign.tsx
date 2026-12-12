'use client';

import { useEffect } from 'react';
import { tipOffset } from '@/lib/tipAlign';

/**
 * Keeps every source tooltip (`.src::after`) on screen: on hover or keyboard focus, shifts it left
 * as far as needed to stay inside the visible area (main's content box, or the scrolling table panel).
 */
export function TipAlign() {
  useEffect(() => {
    const place = (ev: Event) => {
      const el = (ev.target as Element | null)?.closest?.('.src');
      if (!(el instanceof HTMLElement)) return;
      const host = el.closest('.overflow-x-auto') ?? el.closest('main') ?? document.documentElement;
      const r = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      const box = { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight) };
      const width = parseFloat(getComputedStyle(el, '::after').width) || 0;
      el.style.setProperty('--tip-x', `${tipOffset(el.getBoundingClientRect(), width, box)}px`);
    };
    document.addEventListener('pointerover', place);
    document.addEventListener('focusin', place);
    return () => {
      document.removeEventListener('pointerover', place);
      document.removeEventListener('focusin', place);
    };
  }, []);
  return null;
}
