import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DISCLAIMER } from '../lib/contract.ts';
import { SiteNav } from '../components/SiteNav.tsx';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Earshot dashboard', template: '%s · Earshot' },
  description: 'Screen-reader journey runs. Triage, not certification.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <header className="site-header">
          <div className="inner">
            <Link className="brand" href="/">
              Earshot
            </Link>
            <SiteNav />
          </div>
        </header>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <div className="inner">
            <p>{DISCLAIMER}</p>
            <p>Earshot is open source under the Apache-2.0 licence.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
