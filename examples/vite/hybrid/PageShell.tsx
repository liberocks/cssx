import { create, props, sx } from '@cssxio/cssx';
import type { ReactNode, MouseEventHandler } from 'react';

const styles = create({
  page: 'min-h-screen px-6 py-10 text-slate-100 bg-slate-950',
  content: 'flex flex-col max-w-4xl gap-8 mx-auto',
  header: 'flex justify-between items-center flex-wrap gap-4 pb-5 border-b border-slate-700',
  brand: 'tracking-[0.18em] text-sm font-semibold text-cyan-300 uppercase',
  nav: 'flex flex-wrap gap-4 text-sm text-slate-300',
});

const staticOrigin = import.meta.env.BASE_URL.replace(/\/$/, '');

interface PageShellProps {
  readonly testId: 'stock-page' | 'dashboard-page' | 'blog-page';
  readonly onNavigate: MouseEventHandler<HTMLAnchorElement>;
  readonly children: ReactNode;
}

/** Shared navigation and page frame used by stock, dashboard, and article routes. */
export function PageShell({ testId, onNavigate, children }: PageShellProps) {
  return (
    <main data-testid={testId} {...props(styles.page)}>
      <div {...props(styles.content)}>
        <header {...props(styles.header)}>
          <p {...props(styles.brand)}>CSSX Markets</p>
          <nav aria-label="Primary navigation" {...props(styles.nav)}>
            <a href="/stocks/ACME" onClick={onNavigate} className={sx('hover:text-white')}>
              Markets
            </a>
            <a href="/stocks/ORBIT" onClick={onNavigate} className={sx('hover:text-white')}>
              Orbit detail
            </a>
            <a href="/dashboard" onClick={onNavigate} className={sx('hover:text-white')}>
              Dashboard
            </a>
            <a href={`${staticOrigin}/blog/market-notes/`} className={sx('hover:text-white')}>
              Market notes
            </a>
          </nav>
        </header>
        {children}
      </div>
    </main>
  );
}
