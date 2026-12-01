import { hydrateRoot } from 'react-dom/client';

import { App, loadRoutePage } from './App';
import './styles.css';

declare global {
  interface Window {
    __cssxHydrationErrors?: string[];
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root hydration container.');

const pathname = window.location.pathname;
void loadRoutePage(pathname).then((initialPage) => {
  hydrateRoot(root, <App pathname={pathname} initialPage={initialPage} />, {
    onRecoverableError(error) {
      window.__cssxHydrationErrors ??= [];
      window.__cssxHydrationErrors.push(error.message);
    },
  });
  document.documentElement.dataset.hydrated = 'true';
});
