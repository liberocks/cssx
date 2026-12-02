import { createReadStream } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const output = resolve(import.meta.dirname, '../dist/effect-ssr');
const clientDir = join(output, 'client');
const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'));
const serverEntry = pathToFileURL(join(output, manifest.serverEntry));
const { handler, dispose } = await import(serverEntry.href);
const ssrPort = Number(process.env.CSSX_EFFECT_UI_SSR_PORT ?? 4321);
const staticPort = Number(process.env.CSSX_EFFECT_UI_STATIC_PORT ?? 4322);
const staticTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const staticServer = createServer(async (request, response) => {
  response.setHeader('access-control-allow-origin', '*');
  response.setHeader('access-control-allow-methods', 'GET, HEAD, OPTIONS');
  response.setHeader('access-control-allow-headers', '*');
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const relative = normalize(pathname).replace(/^([/\\])+/, '');
  const candidate = resolve(clientDir, relative || 'index.html');
  if (candidate !== clientDir && !candidate.startsWith(`${clientDir}${sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  let file = candidate;
  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    await access(file);
  } catch {
    const routeHtml = `${candidate.replace(/[/\\]+$/, '')}.html`;
    try {
      await access(routeHtml);
      file = routeHtml;
    } catch {
      response.writeHead(404).end('Not found');
      return;
    }
  }
  response.writeHead(200, { 'content-type': staticTypes[extname(file)] ?? 'application/octet-stream' });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).pipe(response);
});

const ssrServer = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? '/', `http://127.0.0.1:${ssrPort}`).pathname;
  if (pathname === '/__health') {
    response.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    response.end(
      JSON.stringify({
        ready: true,
        manifestVersion: manifest.version,
        prerenderedPages: manifest.prerenderedPages,
        serverImportsCompiler: manifest.serverImportsCompiler,
      }),
    );
    return;
  }
  try {
    const webRequest = new Request(new URL(request.url ?? '/', `http://127.0.0.1:${ssrPort}`), {
      method: request.method,
      headers: request.headers,
    });
    const webResponse = await handler(webRequest);
    response.writeHead(webResponse.status, Object.fromEntries(webResponse.headers));
    response.end(Buffer.from(await webResponse.arrayBuffer()));
  } catch (error) {
    console.error('Effect UI SSR request failed:', error);
    response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Internal Server Error');
  }
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await Promise.all([
    new Promise((resolveClose) => ssrServer.close(resolveClose)),
    new Promise((resolveClose) => staticServer.close(resolveClose)),
    dispose(),
  ]);
}
process.once('SIGINT', () => void shutdown().then(() => process.exit(0)));
process.once('SIGTERM', () => void shutdown().then(() => process.exit(0)));

staticServer.listen(staticPort, '127.0.0.1', () => {
  ssrServer.listen(ssrPort, '127.0.0.1', () => {
    console.info(`Effect UI SSR handler listening on http://127.0.0.1:${ssrPort}`);
    console.info(`Effect UI static assets listening on http://127.0.0.1:${staticPort}`);
  });
});
