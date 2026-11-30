import { props, sx, create } from '@cssxio/cssx';
import { useEffect, useState, type MouseEvent } from 'react';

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
});

interface AppProps {
  readonly pathname: string;
}

/** A small stock detail page whose initial route is identical on server and client. */
export function App({ pathname }: AppProps) {
  const [currentPath, setCurrentPath] = useState(pathname);
  const symbol = currentPath.split('/').filter(Boolean).at(-1)?.toUpperCase() ?? 'CSSX';

  useEffect(() => {
    const onPopState = () => setCurrentPath(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.currentTarget;
    if (link.origin !== window.location.origin) return;
    event.preventDefault();
    window.history.pushState({}, '', link.href);
    setCurrentPath(window.location.pathname);
  }

  return (
    <main data-testid="stock-page" {...props(styles.page)}>
      <div {...props(styles.content)}>
        <header {...props(styles.header)}>
          <p {...props(styles.brand)}>CSSX Markets</p>
          <nav aria-label="Primary navigation" {...props(styles.nav)}>
            <a href="/stocks/ACME" onClick={navigate} className={sx('hover:text-white')}>
              Markets
            </a>
            <a href="/stocks/ORBIT" onClick={navigate} className={sx('hover:text-white')}>
              Orbit detail
            </a>
          </nav>
        </header>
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
        </section>
      </div>
    </main>
  );
}
