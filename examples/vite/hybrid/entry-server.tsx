import { renderToString } from 'react-dom/server';

import { App, loadRoutePage } from './App';

interface ClientAssets {
  readonly base: string;
  readonly stylesheets: readonly string[];
  readonly entry?: string;
  readonly modulePreloads: readonly string[];
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

/** Renders a complete SSR document using the prebuilt route and Vite asset manifests. */
export async function renderPage(pathname: string, assets: ClientAssets): Promise<string> {
  const initialPage = await loadRoutePage(pathname);
  const app = renderToString(<App pathname={pathname} initialPage={initialPage} />);
  const stylesheets = [...new Set(assets.stylesheets)]
    .map((file) => `<link rel="stylesheet" href="${escapeAttribute(assets.base + file)}">`)
    .join('');
  const preloads = [...new Set(assets.modulePreloads)]
    .map((file) => `<link rel="modulepreload" href="${escapeAttribute(assets.base + file)}">`)
    .join('');
  const clientScript = assets.entry
    ? `<script type="module" src="${escapeAttribute(assets.base + assets.entry)}"></script>`
    : '';

  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>CSSX hybrid rendering fixture</title>${stylesheets}${preloads}${clientScript}</head><body><div id="root">${app}</div></body></html>`;
}
