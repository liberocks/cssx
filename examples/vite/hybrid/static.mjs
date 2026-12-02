import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientRoot = resolve(fileURLToPath(new URL('../dist/hybrid/client/', import.meta.url)));
const buildRoot = resolve(fileURLToPath(new URL('../dist/hybrid/', import.meta.url)));
const port = Number(process.env.CSSX_HYBRID_STATIC_PORT ?? 4320);
const mime = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
]);

const server = createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const referenceMatch = pathname.match(/^\/__references\/(auto|atomic|composite)\/(.+)$/);
  const root = referenceMatch ? resolve(buildRoot, `reference-${referenceMatch[1]}`) : clientRoot;
  const relative = referenceMatch ? referenceMatch[2] : pathname === '/' ? 'index.html' : pathname.slice(1);
  const filePath = resolve(root, relative);
  if (filePath !== root && !filePath.startsWith(`${root}${sep}`)) {
    response.writeHead(400);
    response.end('Bad path');
    return;
  }
  let target = filePath;
  try {
    const details = await stat(target);
    if (details.isDirectory()) target = resolve(target, 'index.html');
    await stat(target);
  } catch {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  response.writeHead(200, {
    'content-type': mime.get(extname(target)) ?? 'application/octet-stream',
    'cache-control': extname(target) === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    'access-control-allow-origin': '*',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }
  createReadStream(target).pipe(response);
});

server.listen(port, '127.0.0.1', () => console.info(`Hybrid static origin listening on http://127.0.0.1:${port}`));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => process.exit(0)));
}
