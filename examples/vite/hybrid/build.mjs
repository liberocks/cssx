import { collectCssxChunkPreloads, collectCssxChunkStylesheets } from '@cssxio/unplugin/vite';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '..');
const buildRoot = resolve(project, 'dist/hybrid');
const clientDir = join(buildRoot, 'client');
const serverDir = join(buildRoot, 'server');
const viteBin = resolve(project, 'node_modules/vite/bin/vite.js');
const staticOrigin = 'http://127.0.0.1:4320';
const cssxBuildId = process.env.CSSX_BUILD_ID ?? randomBytes(9).toString('base64url');
const routeModules = {
  stock: ['PageShell.tsx', 'pages/StockPage.tsx'],
  dashboard: ['PageShell.tsx', 'pages/DashboardPage.tsx'],
  marketNotes: ['PageShell.tsx', 'pages/MarketNotesPage.tsx'],
};

// The fixture builds three explicit optimizer references, so start each run with a clean local allocator snapshot.
await rm(join(buildRoot, 'classnames.json'), { force: true });

function runVite(args, buildTarget) {
  const result = spawnSync(process.execPath, [viteBin, 'build', '--config', 'hybrid/vite.config.ts', ...args], {
    cwd: project,
    env: { ...process.env, CSSX_BUILD_ID: cssxBuildId, CSSX_HYBRID_BUILD: buildTarget },
    encoding: 'utf8',
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`Vite ${buildTarget} build failed with exit code ${result.status}.`);
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function assetSize(directory, file) {
  const contents = await readFile(join(directory, file));
  return {
    file,
    rawBytes: contents.byteLength,
    gzipBytes: gzipSync(contents, { level: 9 }).byteLength,
    brotliBytes: brotliCompressSync(contents, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
    }).byteLength,
  };
}

async function routeMetrics(directory, routeStylesheets, sharedStylesheets, lazyStylesheets = []) {
  const routeFiles = {};
  const routes = {};
  for (const [route, stylesheets] of Object.entries(routeStylesheets)) {
    const files = [...new Set([...sharedStylesheets, ...stylesheets])];
    routes[route] = files;
    for (const file of files) routeFiles[file] ??= await assetSize(directory, file);
  }
  for (const file of lazyStylesheets) routeFiles[file] ??= await assetSize(directory, file);
  const totals = Object.fromEntries(
    ['rawBytes', 'gzipBytes', 'brotliBytes'].map((sizeKey) => [
      sizeKey,
      Object.fromEntries(
        Object.entries(routes).map(([route, files]) => [
          route,
          files.reduce((total, file) => total + routeFiles[file][sizeKey], 0),
        ]),
      ),
    ]),
  );
  const cachedFiles = [...new Set(Object.values(routes).flat())];
  const cachedTotals = Object.fromEntries(
    ['rawBytes', 'gzipBytes', 'brotliBytes'].map((sizeKey) => [
      sizeKey,
      cachedFiles.reduce((total, file) => total + routeFiles[file][sizeKey], 0),
    ]),
  );
  const cachedWithLazyFiles = [...new Set([...cachedFiles, ...lazyStylesheets])];
  const cachedWithLazy = Object.fromEntries(
    ['rawBytes', 'gzipBytes', 'brotliBytes'].map((sizeKey) => [
      sizeKey,
      cachedWithLazyFiles.reduce((total, file) => total + routeFiles[file][sizeKey], 0),
    ]),
  );
  return {
    routes,
    assets: routeFiles,
    initialRouteTotals: totals,
    cachedAllRoutes: cachedTotals,
    lazyStylesheets: [...lazyStylesheets],
    cachedIncludingLazyWidget: cachedWithLazy,
  };
}

runVite([], 'client');
for (const reference of ['auto', 'atomic', 'composite']) runVite([], `reference-${reference}`);
runVite(['--ssr', 'entry-server.tsx'], 'server');
for (const reference of ['auto', 'atomic', 'composite']) {
  runVite(['--ssr', 'entry-server.tsx'], `server-reference-${reference}`);
}

const viteManifest = await readJson(join(clientDir, '.vite/manifest.json'));
const viteSsrManifest = await readJson(join(clientDir, '.vite/ssr-manifest.json'));
const chunkManifest = await readJson(join(clientDir, 'cssx-chunks.json'));
const htmlEntry = Object.entries(viteManifest).find(([, item]) => item.src === 'index.html' && item.isEntry);
if (!htmlEntry) throw new Error('Vite manifest does not contain its index.html entry.');
const entryFile = htmlEntry[1].file;
const entryChunk = Object.values(chunkManifest.chunks).find((chunk) => chunk.file === entryFile);
if (!entryChunk) throw new Error(`CSSX chunk manifest does not contain the HTML entry chunk ${entryFile}.`);
const htmlStylesheets = htmlEntry[1].css ?? [];
const routeStylesheets = Object.fromEntries(
  Object.entries(routeModules).map(([route, moduleIds]) => [
    route,
    collectCssxChunkStylesheets(chunkManifest, moduleIds),
  ]),
);
const routePreloads = Object.fromEntries(
  Object.entries(routeModules).map(([route, moduleIds]) => [
    route,
    collectCssxChunkPreloads(chunkManifest, ['entry-client.tsx', ...moduleIds]).filter((file) => file !== entryFile),
  ]),
);
const modulePreloads = routePreloads.stock;
const lazyChunk = Object.values(chunkManifest.chunks).find(
  (chunk) =>
    chunk.dynamicImports.length === 0 &&
    Object.entries(chunkManifest.modules).some(
      ([moduleId, files]) => moduleId === 'widget-entry.ts' && files.includes(chunk.file),
    ),
);
if (!lazyChunk || lazyChunk.css.length === 0) {
  throw new Error('The lazy widget must have a separately emitted CSS file in cssx-chunks.json.');
}
const referenceLazyCss = {};
for (const reference of ['auto', 'atomic', 'composite']) {
  const referenceManifest = await readJson(join(buildRoot, `reference-${reference}`, '.vite/manifest.json'));
  const widgetEntry = Object.entries(referenceManifest).find(([key]) => key === 'widget-entry.ts')?.[1];
  referenceLazyCss[reference] = widgetEntry?.css ?? [];
}

for (const [route, moduleIds] of Object.entries(routeModules)) {
  const missing = moduleIds.filter((moduleId) => !chunkManifest.modules[moduleId]);
  if (missing.length > 0)
    throw new Error(`The ${route} route modules are missing from cssx-chunks.json: ${missing.join(', ')}.`);
}

const references = {};
for (const reference of ['auto', 'atomic', 'composite']) {
  const directory = join(buildRoot, `reference-${reference}`);
  const referenceManifest = await readJson(join(directory, '.vite/manifest.json'));
  const referenceHtml = Object.values(referenceManifest).find((item) => item.src === 'index.html' && item.isEntry);
  if (!referenceHtml) throw new Error(`The ${reference} reference build has no HTML entry.`);
  const files = new Set(referenceHtml.css ?? []);
  const generatedCssx = (await readdir(join(directory, 'assets')))
    .find((file) => /^cssx\.[a-zA-Z0-9_-]+\.css$/.test(file))
    ?.replace(/^/, 'assets/');
  if (generatedCssx) files.add(generatedCssx);
  if (files.size === 0) {
    throw new Error(`The ${reference} reference build did not emit a CSSX stylesheet.`);
  }
  references[reference] = {
    stylesheets: [...files],
    metrics: await routeMetrics(
      directory,
      Object.fromEntries(Object.keys(routeModules).map((route) => [route, []])),
      [...files],
      referenceLazyCss[reference],
    ),
  };
}

const metrics = await routeMetrics(clientDir, routeStylesheets, htmlStylesheets, lazyChunk.css);
const serverEntryPath = join(serverDir, 'entry-server.js');
async function readJavaScriptFiles(directory) {
  const { readdir } = await import('node:fs/promises');
  const files = await readdir(directory, { withFileTypes: true });
  const sources = await Promise.all(
    files.map(async (file) => {
      const path = join(directory, file.name);
      if (file.isDirectory()) return readJavaScriptFiles(path);
      if (file.isFile() && file.name.endsWith('.js')) return [await readFile(path, 'utf8')];
      return [];
    }),
  );
  return sources.flat();
}
const serverBundle = (await readJavaScriptFiles(serverDir)).join('\n');
const forbiddenCompilerImports = ['@cssxio/compiler', '@cssxio/unplugin', 'libcssx_compiler'];
const serverImportsCompiler = forbiddenCompilerImports.some((specifier) => serverBundle.includes(specifier));
if (serverImportsCompiler) throw new Error('The production SSR bundle must not import the CSSX compiler or plugin.');

const stylesheetChecksums = {};
for (const stylesheet of [...new Set([...htmlStylesheets, ...Object.values(routeStylesheets).flat()])]) {
  const contents = await readFile(join(clientDir, stylesheet));
  stylesheetChecksums[stylesheet] = createHash('sha256').update(contents).digest('hex');
}
const manifest = {
  version: 2,
  base: `${staticOrigin}/`,
  chunkManifest: 'cssx-chunks.json',
  chunkManifestFormatVersion: chunkManifest.formatVersion,
  htmlStylesheets,
  routeStylesheets,
  routePreloads,
  stylesheets: [...new Set([...htmlStylesheets, ...routeStylesheets.stock])],
  stylesheetChecksums,
  references: Object.fromEntries(
    Object.entries(references).map(([name, reference]) => [
      name,
      { stylesheets: reference.stylesheets, serverEntry: `server-reference-${name}/entry-server.js` },
    ]),
  ),
  entry: entryFile,
  modulePreloads,
  lazyWidget: { chunk: lazyChunk.file, stylesheets: lazyChunk.css },
  prerenderedPages: ['/blog/market-notes/'],
  serverEntry: 'server/entry-server.js',
  serverImportsCompiler,
  viteManifest,
  viteSsrManifest,
  metrics: {
    description:
      'Per-file raw, gzip and Brotli sizes; routes count each linked CSS response, cachedAllRoutes counts shared and route assets once, and cachedIncludingLazyWidget adds lazy widget CSS once.',
    chunked: metrics,
    references,
  },
};

await writeFile(join(buildRoot, 'hybrid-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const { renderPage } = await import(`${pathToFileURL(serverEntryPath).href}?build=${Date.now()}`);
const blogPath = resolve(clientDir, 'blog/market-notes');
await mkdir(blogPath, { recursive: true });
const staticBlogHtml = await renderPage('/blog/market-notes/', {
  base: manifest.base,
  stylesheets: [...new Set([...htmlStylesheets, ...routeStylesheets.marketNotes])],
  entry: manifest.entry,
  modulePreloads: routePreloads.marketNotes,
});
await writeFile(join(blogPath, 'index.html'), `${staticBlogHtml}\n`);

console.info(`CSSX chunk manifest: ${manifest.chunkManifest} (format ${manifest.chunkManifestFormatVersion})`);
console.info(`Prerendered pages: ${manifest.prerenderedPages.join(', ')}`);
console.info(`SSR server bundle: ${manifest.serverEntry}; CSSX compiler imports: ${manifest.serverImportsCompiler}`);
for (const [route, sizes] of Object.entries(metrics.initialRouteTotals.brotliBytes)) {
  const gzipChunked = metrics.initialRouteTotals.gzipBytes[route];
  const gzipAuto = references.auto.metrics.initialRouteTotals.gzipBytes[route];
  console.info(
    `CSS ${route}: chunked gzip=${gzipChunked} B / Brotli=${sizes} B; ` +
      `auto gzip=${gzipAuto} B / Brotli=${references.auto.metrics.initialRouteTotals.brotliBytes[route]} B`,
  );
}
console.info(
  `CSS cached all routes: chunked gzip=${metrics.cachedAllRoutes.gzipBytes} B / Brotli=${metrics.cachedAllRoutes.brotliBytes} B; ` +
    `auto gzip=${references.auto.metrics.cachedAllRoutes.gzipBytes} B / Brotli=${references.auto.metrics.cachedAllRoutes.brotliBytes} B`,
);
console.info(
  `CSS cached routes plus lazy widget: chunked gzip=${metrics.cachedIncludingLazyWidget.gzipBytes} B / ` +
    `Brotli=${metrics.cachedIncludingLazyWidget.brotliBytes} B; auto gzip=${references.auto.metrics.cachedIncludingLazyWidget.gzipBytes} B / ` +
    `Brotli=${references.auto.metrics.cachedIncludingLazyWidget.brotliBytes} B`,
);
