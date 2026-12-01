import { create, props, sx } from '@cssxio/cssx';

import { PageShell } from '../PageShell';
import type { RoutePageProps } from '../route-types';

const styles = create({
  heading: 'tracking-tight text-4xl font-semibold',
  summary: 'max-w-2xl leading-7 text-base text-slate-300',
  dashboard: 'grid gap-4 p-6 rounded-xl border-slate-700 border bg-slate-900 sm:grid-cols-2',
});

/** Client-enhanced portfolio dashboard using the shared route shell. */
export function DashboardPage({ clientReady, onNavigate }: RoutePageProps) {
  return (
    <PageShell testId="dashboard-page" onNavigate={onNavigate}>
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
    </PageShell>
  );
}
