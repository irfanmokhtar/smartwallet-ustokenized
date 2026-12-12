'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV, navActive } from '@/lib/nav';

export function Nav() {
  const pathname = usePathname() ?? '/';
  return (
    <nav className="flex gap-1 rounded-full border border-rule bg-card p-1 text-sm">
      {NAV.map((n) => {
        const on = navActive(pathname, n.href);
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={on ? 'page' : undefined}
            className={`rounded-full px-3 py-1.5 text-ink no-underline ${on ? 'bg-gecko-soft font-semibold' : 'hover:bg-paper'}`}
          >
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}
