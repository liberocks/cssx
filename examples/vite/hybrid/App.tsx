import { props, sx, create } from '@cssxio/cssx';
import { useEffect, useRef, useState, type MouseEvent } from 'react';

import marketNotesMarkdown from './content/market-notes.md?raw';

const styles = create({
  page: 'min-h-screen px-6 py-10 text-slate-100 bg-slate-950',
  content: 'flex flex-col max-w-4xl gap-8 mx-auto',
  header: 'flex justify-between items-center flex-wrap gap-4 pb-5 border-b border-slate-700',
  brand: 'tracking-[0.18em] text-sm font-semibold text-cyan-300 uppercase',
  nav: 'flex flex-wrap gap-4 text-sm text-slate-300',
  heading: 'tracking-tight text-4xl font-semibold',
  summary: 'max-w-2xl leading-7 text-base text-slate-300',
  panel: 'grid gap-5 p-6 rounded-xl border-slate-700 border bg-slate-900 sm:grid-cols-3',
  metric: 'flex flex-col gap-2',
  label: 'tracking-[0.14em] text-xs text-slate-400 uppercase',
  value: 'text-2xl font-semibold tabular-nums',
  change: 'text-sm font-medium text-emerald-300',
  article: 'flex flex-col max-w-2xl gap-5 p-6 rounded-xl border-slate-700 border bg-slate-900',
  dashboard: 'grid gap-4 p-6 rounded-xl border-slate-700 border bg-slate-900 sm:grid-cols-2',
});

const staticOrigin = import.meta.env.BASE_URL.replace(/\/$/, '');

interface AppProps {
  readonly pathname: string;
}

/** A small stock detail page whose initial route is identical on server and client. */
export function App({ pathname }: AppProps) {
  const [currentPath, setCurrentPath] = useState(pathname);
  const [clientReady, setClientReady] = useState(false);
  const widgetHost = useRef<HTMLDivElement>(null);
  const stockMatch = currentPath.match(/^\/stocks\/([^/]+)(?:\/widget)?\/?$/);
  const symbol = stockMatch?.[1]?.toUpperCase() ?? 'ACME';
  const isWidgetRoute = currentPath.includes('/widget');

  useEffect(() => {
    setClientReady(true);
    const onPopState = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!isWidgetRoute || !widgetHost.current) {
      return;
    }

    let disposed = false;
    let unmountWidget: (() => void) | undefined;
    void import('./widget-entry').then(({ mountQuoteWidget }) => {
      if (disposed || !widgetHost.current) return;
      unmountWidget = mountQuoteWidget(widgetHost.current);
    });
    return () => {
      disposed = true;
      unmountWidget?.();
    };
  }, [currentPath, isWidgetRoute]);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.currentTarget;
    if (link.origin !== window.location.origin) return;
    event.preventDefault();
    window.history.pushState({}, '', link.href);
    setCurrentPath(window.location.pathname);
  }

  const navigation = (
    <header {...props(styles.header)}>
      <p {...props(styles.brand)}>CSSX Markets</p>
      <nav aria-label="Primary navigation" {...props(styles.nav)}>
        <a href="/stocks/ACME" onClick={navigate} className={sx('hover:text-white')}>
          Markets
        </a>
        <a href="/stocks/ORBIT" onClick={navigate} className={sx('hover:text-white')}>
          Orbit detail
        </a>
        <a href="/dashboard" onClick={navigate} className={sx('hover:text-white')}>
          Dashboard
        </a>
        <a href={`${staticOrigin}/blog/market-notes/`} className={sx('hover:text-white')}>
          Market notes
        </a>
      </nav>
    </header>
  );

  if (currentPath === '/dashboard') {
    return (
      <main data-testid="dashboard-page" {...props(styles.page)}>
        <div {...props(styles.content)}>
          {navigation}
          <section aria-labelledby="dashboard-title" className={sx('flex flex-col gap-5')}>
            <h1 id="dashboard-title" {...props(styles.heading)}>
              Portfolio dashboard
            </h1>
            {clientReady ? (
              <div data-testid="csr-dashboard" {...props(styles.dashboard)}>
                <p>ACME position: 24 shares</p>
                <p>ORBIT position: 12 shares</p>
              </div>
            ) : (
              <p data-testid="dashboard-placeholder" {...props(styles.summary)}>
                Dashboard data loads in the browser.
              </p>
            )}
          </section>
        </div>
      </main>
    );
  }

  if (currentPath.startsWith('/blog/market-notes')) {
    const [markdownTitle = '# Market notes', ...markdownParagraphs] = marketNotesMarkdown.trim().split(/\n\s*\n/);
    const title = markdownTitle.replace(/^#\s+/, '');
    return (
      <main data-testid="blog-page" {...props(styles.page)}>
        <div {...props(styles.content)}>
          {navigation}
          <article {...props(styles.article)}>
            <p {...props(styles.brand)}>Static Markdown / market notes</p>
            <h1 {...props(styles.heading)}>{title}</h1>
            {markdownParagraphs.map((paragraph) => (
              <p key={paragraph} {...props(styles.summary)}>
                {paragraph.replace(/\s*\n\s*/g, ' ')}
              </p>
            ))}
          </article>
        </div>
      </main>
    );
  }

  return (
    <main data-testid="stock-page" {...props(styles.page)}>
      <div {...props(styles.content)}>
        {navigation}
        <section aria-labelledby="stock-title" className={sx('flex flex-col gap-5')}>
          <div>
            <p className={sx('mb-3 text-sm text-cyan-300')}>Market overview / {symbol}</p>
            <h1 id="stock-title" {...props(styles.heading)}>
              {symbol} stock detail
            </h1>
          </div>
          <p {...props(styles.summary)}>
            Public market data is rendered on the server, styled from a prebuilt CSSX asset, and hydrated in the
            browser.
          </p>
          <div
            data-testid="custom-utility-scroll-area"
            className={sx('scrollbar-hidden overflow-auto max-h-24')}
            aria-label="Scrollable custom utility fixture"
          >
            <div className={sx('h-48')}>This area uses a project-defined scrollbar-hidden utility.</div>
          </div>
          <dl aria-label={`${symbol} market data`} {...props(styles.panel)}>
            <div {...props(styles.metric)}>
              <dt {...props(styles.label)}>Last price</dt>
              <dd {...props(styles.value)}>$184.20</dd>
            </div>
            <div {...props(styles.metric)}>
              <dt {...props(styles.label)}>Today</dt>
              <dd {...props(styles.change)}>+2.4%</dd>
            </div>
            <div {...props(styles.metric)}>
              <dt {...props(styles.label)}>Updated</dt>
              <dd className={sx('text-base font-medium')}>4:00 PM ET</dd>
            </div>
          </dl>
          <a
            data-testid="widget-link"
            href={`/stocks/${symbol}/widget`}
            onClick={navigate}
            className={sx('w-fit px-4 py-2 text-sm text-cyan-200 rounded-md border-cyan-700 border hover:bg-slate-800')}
          >
            Open quote widget
          </a>
          {isWidgetRoute && (
            <section aria-label="Quote widget" className={sx('flex flex-col gap-3')}>
              <div ref={widgetHost} data-testid="widget-host" className={sx('min-h-16')}>
                <p data-testid="widget-placeholder">Interactive quote widget loads on demand.</p>
              </div>
            </section>
          )}
        </section>
      </div>
    </main>
  );
}
