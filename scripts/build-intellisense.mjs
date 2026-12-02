import { build } from 'esbuild';
import { builtinModules } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = resolve(repositoryRoot, 'packages/intellisense/dist/extension.js');
const result = await build({
  entryPoints: [resolve(repositoryRoot, 'packages/intellisense/src/extension.js')],
  outfile: outputPath,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  minify: true,
  legalComments: 'none',
  metafile: true,
});

const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const output = Object.values(result.metafile.outputs).find(({ entryPoint }) => entryPoint);
const unbundled = (output?.imports ?? []).filter(
  ({ external, path }) => external && path !== 'vscode' && !builtins.has(path),
);

if (unbundled.length > 0) {
  throw new Error(`IntelliSense VSIX has unbundled runtime imports: ${unbundled.map(({ path }) => path).join(', ')}`);
}

console.log(`Built self-contained IntelliSense extension: ${outputPath}`);
