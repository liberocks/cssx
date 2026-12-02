import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '..');
const buildRoot = resolve(project, 'dist/hybrid');
const manifest = JSON.parse(await readFile(join(buildRoot, 'hybrid-manifest.json'), 'utf8'));
if (manifest.serverImportsCompiler !== false) {
  throw new Error('Refusing to start: the SSR server manifest reports a CSSX compiler import.');
}
const { renderPage } = await import(pathToFileURL(join(buildRoot, manifest.serverEntry)).href);
const referenceRenderers = new Map(
  await Promise.all(
    Object.entries(manifest.references ?? {}).map(async ([name, reference]) => {
      const renderer = await import(pathToFileURL(join(buildRoot, reference.serverEntry)).href);
      return [name, renderer.renderPage];
    }),
  ),
);
const autoRenderer = referenceRenderers.get('auto');
const atomicRenderer = referenceRenderers.get('atomic');
const compositeRenderer = referenceRenderers.get('composite');
if (
  typeof autoRenderer !== 'function' ||
  typeof atomicRenderer !== 'function' ||
  typeof compositeRenderer !== 'function'
) {
  throw new Error('Hybrid manifest is missing an SSR reference renderer.');
}
const port = Number(process.env.CSSX_HYBRID_SERVER_PORT ?? 4319);

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (url.pathname === '/__health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        ready: true,
        manifestVersion: manifest.version,
        chunkManifestFormatVersion: manifest.chunkManifestFormatVersion,
        serverImportsCompiler: false,
      }),
    );
    return;
  }
  if (url.pathname === '/__metrics') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(manifest.metrics));
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' });
    response.end();
    return;
  }
  if (!/^\/(?:stocks\/[^/]+(?:\/widget)?|dashboard|)$/.test(url.pathname)) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  const pathname = url.pathname === '/' ? '/stocks/ACME' : url.pathname;
  const reference = url.searchParams.get('cssxReference');
  const references = manifest.references ?? {};
  const referenceAssets =
    reference === 'auto'
      ? references.auto
      : reference === 'atomic'
        ? references.atomic
        : reference === 'composite'
          ? references.composite
          : undefined;
  if (reference && !referenceAssets) {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    response.end(`Unknown CSSX reference mode: ${reference}`);
    return;
  }
  const routeKey =
    pathname === '/dashboard' ? 'dashboard' : pathname.startsWith('/blog/market-notes') ? 'marketNotes' : 'stock';
  const renderOptions = {
    base: referenceAssets ? `${manifest.base}__references/${reference}/` : manifest.base,
    stylesheets: referenceAssets
      ? referenceAssets.stylesheets
      : [...new Set([...manifest.htmlStylesheets, ...(manifest.routeStylesheets[routeKey] ?? [])])],
    entry: referenceAssets ? undefined : manifest.entry,
    modulePreloads: referenceAssets ? [] : manifest.routePreloads[routeKey],
  };
  let html;
  if (reference === 'auto') {
    html = await autoRenderer(pathname, renderOptions);
  } else if (reference === 'atomic') {
    html = await atomicRenderer(pathname, renderOptions);
  } else if (reference === 'composite') {
    html = await compositeRenderer(pathname, renderOptions);
  } else {
    html = await renderPage(pathname, renderOptions);
  }
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-cssx-build-mode': 'precompiled',
  });
  response.end(request.method === 'HEAD' ? undefined : html);
});

server.listen(port, '127.0.0.1', () => console.info(`Hybrid SSR server listening on http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
