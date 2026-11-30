import { renderToString } from 'react-dom/server';

import { App } from './App';

interface ClientAssets {
  readonly base: string;
  readonly cssxStylesheet: string;
  readonly stylesheets: readonly string[];
  readonly entry: string;
  readonly modulePreloads: readonly string[];
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

/** Renders a complete SSR document using only the prebuilt CSSX and Vite asset manifest. */
export function renderPage(pathname: string, assets: ClientAssets): string {
  const app = renderToString(<App pathname={pathname} />);
  const stylesheets = [assets.cssxStylesheet, ...assets.stylesheets]
    .map((file) => `<link rel="stylesheet" href="${escapeAttribute(assets.base + file)}">`)
    .join('');
  const preloads = assets.modulePreloads
    .map((file) => `<link rel="modulepreload" href="${escapeAttribute(assets.base + file)}">`)
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>CSSX hybrid rendering fixture</title>${stylesheets}${preloads}<script type="module" src="${escapeAttribute(assets.base + assets.entry)}"></script></head><body><div id="root">${app}</div></body></html>`;
}
