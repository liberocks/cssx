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
const port = Number(process.env.CSSX_HYBRID_SERVER_PORT ?? 4319);

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (url.pathname === '/__health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ready: true, manifestVersion: manifest.version, serverImportsCompiler: false }));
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

  const html = renderPage(url.pathname === '/' ? '/stocks/ACME' : url.pathname, {
    base: manifest.base,
    cssxStylesheet: manifest.cssxStylesheet,
    stylesheets: manifest.stylesheets,
    entry: manifest.entry,
    modulePreloads: manifest.modulePreloads,
  });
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
