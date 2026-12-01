import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const output = resolve(import.meta.dirname, '../dist/effect-ssr');
const clientDir = join(output, 'client');
const serverDir = join(output, 'server');
const staticOrigin = 'http://127.0.0.1:4322';

async function javascriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return javascriptFiles(path);
      if (entry.isFile() && entry.name.endsWith('.js')) return [path];
      return [];
    }),
  );
  return nested.flat();
}

const serverFiles = await javascriptFiles(serverDir);
if (serverFiles.length === 0) throw new Error('Effect UI SSR plugin did not emit a server handler.');
const serverSource = (await Promise.all(serverFiles.map((path) => readFile(path, 'utf8')))).join('\n');
const forbiddenCompilerImports = ['@cssxio/compiler', '@cssxio/unplugin', 'libcssx_compiler'];
const serverImportsCompiler = forbiddenCompilerImports.some((specifier) => serverSource.includes(specifier));
if (serverImportsCompiler) throw new Error('Effect UI production handler imports the CSSX compiler or plugin.');

const cssPath = join(clientDir, 'cssx.css');
const css = await readFile(cssPath, 'utf8');
const classNames = [
  ...new Set(
    [...serverSource.matchAll(/className":\s*"([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/)).filter(Boolean),
  ),
];
if (classNames.length === 0) throw new Error('Effect UI server output contains no CSSX classes.');
const missingClasses = classNames.filter((className) => !css.includes(`.${className}`));
if (missingClasses.length > 0) {
  throw new Error(`Effect UI static CSSX stylesheet is missing server classes: ${missingClasses.join(', ')}.`);
}

const blogHtml = await readFile(join(clientDir, 'blog/market-notes.html'), 'utf8');
if (!blogHtml.includes('Market notes') || !blogHtml.includes('JavaScript is disabled')) {
  throw new Error('Effect UI build did not prerender the complete Markdown route.');
}
if (!blogHtml.includes(`${staticOrigin}/cssx.css`)) {
  throw new Error('Effect UI prerendered page does not reference the split-origin CSSX stylesheet.');
}
const manifest = {
  version: 1,
  staticOrigin,
  serverEntry: 'server/index.js',
  serverImportsCompiler,
  cssxStylesheet: 'cssx.css',
  cssxSha256: createHash('sha256').update(css).digest('hex'),
  serverCssxClasses: classNames,
  prerenderedPages: ['/blog/market-notes'],
};
await writeFile(join(output, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.info(`Effect UI CSSX stylesheet: cssx.css (${manifest.cssxSha256.slice(0, 12)})`);
console.info(`Effect UI server imports compiler: ${manifest.serverImportsCompiler}`);
console.info(`Effect UI prerendered pages: ${manifest.prerenderedPages.join(', ')}`);
