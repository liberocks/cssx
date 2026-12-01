import { useEffect, useState, type MouseEvent } from 'react';

import type { RoutePage } from './route-types';

/** Resolves only the route component needed by an SSR request or browser navigation. */
export async function loadRoutePage(pathname: string): Promise<RoutePage> {
  if (pathname === '/dashboard') {
    return (await import('./pages/DashboardPage')).DashboardPage;
  }
  if (pathname.startsWith('/blog/market-notes')) {
    return (await import('./pages/MarketNotesPage')).MarketNotesPage;
  }
  return (await import('./pages/StockPage')).StockPage;
}

interface AppProps {
  readonly pathname: string;
  readonly initialPage: RoutePage;
}

/** Hybrid route switcher whose page CSS is loaded with each route's JavaScript chunk. */
export function App({ pathname, initialPage }: AppProps) {
  const [currentPath, setCurrentPath] = useState(pathname);
  const [RoutePage, setRoutePage] = useState<RoutePage>(() => initialPage);
  const [clientReady, setClientReady] = useState(false);

  useEffect(() => {
    setClientReady(true);
    const onPopState = () => {
      const nextPath = window.location.pathname;
      setCurrentPath(nextPath);
      void loadRoutePage(nextPath).then((page) => {
        if (window.location.pathname === nextPath) setRoutePage(() => page);
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.currentTarget;
    if (link.origin !== window.location.origin) return;
    event.preventDefault();
    const nextPath = new URL(link.href).pathname;
    window.history.pushState({}, '', link.href);
    setCurrentPath(nextPath);
    void loadRoutePage(nextPath).then((page) => {
      if (window.location.pathname === nextPath) setRoutePage(() => page);
    });
  }

  return <RoutePage pathname={currentPath} clientReady={clientReady} onNavigate={navigate} />;
}
