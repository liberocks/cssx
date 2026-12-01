import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, '..');
const clientDir = resolve(project, 'dist/hybrid/client');
const serverDir = resolve(project, 'dist/hybrid/server');
const viteBin = resolve(project, 'node_modules/vite/bin/vite.js');
const staticOrigin = 'http://127.0.0.1:4320';

function runVite(args, buildTarget) {
  const result = spawnSync(process.execPath, [viteBin, 'build', '--config', 'hybrid/vite.config.ts', ...args], {
    cwd: project,
    env: { ...process.env, CSSX_HYBRID_BUILD: buildTarget },
    encoding: 'utf8',
  });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`Vite ${buildTarget} build failed with exit code ${result.status}.`);
}

runVite([], 'client');
runVite(['--ssr', 'entry-server.tsx'], 'server');

const clientManifest = JSON.parse(await readFile(join(clientDir, '.vite/manifest.json'), 'utf8'));
const ssrManifest = JSON.parse(await readFile(join(clientDir, '.vite/ssr-manifest.json'), 'utf8'));
const htmlEntry = Object.entries(clientManifest).find(([, item]) => item.src === 'index.html' && item.isEntry);
if (!htmlEntry) throw new Error('Vite manifest does not contain its index.html entry.');
const clientEntry = Object.entries(clientManifest).find(([, item]) => item.file === htmlEntry[1].file);
if (!clientEntry) throw new Error('Vite manifest does not contain the JavaScript entry imported by index.html.');
const lazyEntry = Object.entries(clientManifest).find(([key]) => key.endsWith('widget-entry.ts'));
if (!lazyEntry || !(lazyEntry[1].css?.length > 0)) {
  throw new Error('The lazy widget must have a separately emitted CSS file in the Vite manifest.');
}

const importedChunks = new Set();
const stylesheets = new Set();
function visitChunk(key) {
  if (importedChunks.has(key)) return;
  importedChunks.add(key);
  const chunk = clientManifest[key];
  if (!chunk) throw new Error(`Vite manifest references missing chunk ${key}.`);
  for (const cssFile of chunk.css ?? []) stylesheets.add(cssFile);
  for (const imported of chunk.imports ?? []) visitChunk(imported);
}
visitChunk(clientEntry[0]);
importedChunks.delete(clientEntry[0]);
for (const cssFile of htmlEntry[1].css ?? []) stylesheets.add(cssFile);

const clientAssetsDir = join(clientDir, 'assets');
const cssxFileName = (await readdir(clientAssetsDir)).find((file) => /^cssx\.[a-zA-Z0-9_-]+\.css$/.test(file));
if (!cssxFileName) throw new Error('The client build did not emit its content-addressed CSSX stylesheet.');
const cssxCss = await readFile(join(clientAssetsDir, cssxFileName), 'utf8');

const serverEntryPath = join(serverDir, 'entry-server.js');
async function readJavaScriptFiles(directory) {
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
const serverBundles = await readJavaScriptFiles(serverDir);
const serverBundle = serverBundles.join('\n');
const forbiddenCompilerImports = ['@cssxio/compiler', '@cssxio/unplugin', 'libcssx_compiler'];
const serverImportsCompiler = forbiddenCompilerImports.some((specifier) => serverBundle.includes(specifier));
if (serverImportsCompiler)
  throw new Error('The production SSR server bundle must not import the CSSX compiler or plugin.');
const serverClassNames = [...new Set(serverBundle.match(/\bs[a-z0-9]{14}\b/g) ?? [])];
if (serverClassNames.length === 0) throw new Error('The SSR bundle contains no generated CSSX class names.');
const missingServerClasses = serverClassNames.filter((className) => !cssxCss.includes(`.${className}`));
if (missingServerClasses.length > 0) {
  throw new Error(`The client CSSX asset is missing SSR classes: ${missingServerClasses.join(', ')}.`);
}

const cssxSha256 = createHash('sha256').update(cssxCss).digest('hex');
const manifest = {
  version: 1,
  base: `${staticOrigin}/`,
  cssxStylesheet: `assets/${cssxFileName}`,
  cssxSha256,
  stylesheets: [...stylesheets],
  entry: htmlEntry[1].file,
  modulePreloads: [...importedChunks].map((key) => clientManifest[key].file),
  lazyWidget: {
    chunk: lazyEntry[1].file,
    stylesheets: lazyEntry[1].css,
  },
  prerenderedPages: ['/blog/market-notes/'],
  serverEntry: 'server/entry-server.js',
  serverImportsCompiler,
  viteManifest: clientManifest,
  viteSsrManifest: ssrManifest,
};

await writeFile(resolve(project, 'dist/hybrid/hybrid-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
const { renderPage } = await import(`${pathToFileURL(serverEntryPath).href}?build=${Date.now()}`);
const blogPath = resolve(clientDir, 'blog/market-notes');
await mkdir(blogPath, { recursive: true });
const staticBlogHtml = renderPage('/blog/market-notes/', {
  base: manifest.base,
  cssxStylesheet: manifest.cssxStylesheet,
  stylesheets: manifest.stylesheets,
  entry: manifest.entry,
  modulePreloads: manifest.modulePreloads,
});
await writeFile(join(blogPath, 'index.html'), `${staticBlogHtml}\n`);
console.info(`Hybrid assets: ${manifest.cssxStylesheet} (${cssxSha256.slice(0, 12)})`);
console.info(`SSR server bundle: ${manifest.serverEntry}; CSSX compiler imports: ${manifest.serverImportsCompiler}`);
console.info(`Prerendered pages: ${manifest.prerenderedPages.join(', ')}`);
