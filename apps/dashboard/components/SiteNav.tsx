'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: 'Runs' },
  { href: '/leaderboard/', label: 'Benchmark leaderboard' },
] as const;

/** Main navigation. Marks the current page with aria-current. */
export function SiteNav() {
  const pathname = usePathname();
  const isCurrent = (href: string): boolean =>
    href === '/'
      ? pathname === '/' || pathname.startsWith('/runs')
      : pathname.startsWith(href.replace(/\/$/, ''));
  return (
    <nav aria-label="Main">
      <ul>
        {LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} aria-current={isCurrent(l.href) ? 'page' : undefined}>
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
