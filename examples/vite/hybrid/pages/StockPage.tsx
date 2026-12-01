import { create, props, sx } from '@cssxio/cssx';
import { useEffect, useRef } from 'react';

import { PageShell } from '../PageShell';
import type { RoutePageProps } from '../route-types';

const styles = create({
  heading: 'tracking-tight text-4xl font-semibold',
  summary: 'max-w-2xl leading-7 text-base text-slate-300',
  panel: 'grid gap-5 p-6 rounded-xl border-slate-700 border bg-slate-900 sm:grid-cols-3',
  metric: 'flex flex-col gap-2',
  label: 'tracking-[0.14em] text-xs text-slate-400 uppercase',
  value: 'text-2xl font-semibold tabular-nums',
  change: 'text-sm font-medium text-emerald-300',
});

/** Server-rendered stock detail page with an optional imperative lazy widget. */
export function StockPage({ pathname, onNavigate }: RoutePageProps) {
  const widgetHost = useRef<HTMLDivElement>(null);
  const stockMatch = pathname.match(/^\/stocks\/([^/]+)(?:\/widget)?\/?$/);
  const symbol = stockMatch?.[1]?.toUpperCase() ?? 'ACME';
  const isWidgetRoute = pathname.includes('/widget');

  useEffect(() => {
    if (!isWidgetRoute || !widgetHost.current) return;
    let disposed = false;
    let unmountWidget: (() => void) | undefined;
    void import('../widget-entry').then(({ mountQuoteWidget }) => {
      if (disposed || !widgetHost.current) return;
      unmountWidget = mountQuoteWidget(widgetHost.current);
    });
    return () => {
      disposed = true;
      unmountWidget?.();
    };
  }, [isWidgetRoute, pathname]);

  return (
    <PageShell testId="stock-page" onNavigate={onNavigate}>
      <section aria-labelledby="stock-title" className={sx('flex flex-col gap-5')}>
        <div>
          <p className={sx('mb-3 text-sm text-cyan-300')}>Market overview / {symbol}</p>
          <h1 id="stock-title" {...props(styles.heading)}>
            {symbol} stock detail
          </h1>
        </div>
        <p {...props(styles.summary)}>
          Public market data is rendered on the server, styled from a prebuilt CSSX asset, and hydrated in the browser.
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
          onClick={onNavigate}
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
    </PageShell>
  );
}
