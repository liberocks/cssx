import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const [framework, mode] = process.argv.slice(2);
if (!framework || !['development', 'production'].includes(mode)) {
  throw new Error('Usage: node tests/scripts/run-framework-test.mjs <framework> <development|production>');
}

const root = resolve(import.meta.dirname, '../..');
// Avoid matching the effect-ui-ssr folder when running the effect-ui fixture.
const testFilter = framework === 'effect-ui' ? 'tests/effect-ui/' : framework;
if (framework === 'effect-ui-ssr') {
  const example = resolve(root, 'examples/effect-ui');
  const steps = [
    [resolve(example, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'ssr/vite.config.ts'],
    [resolve(example, 'ssr/build.mjs')],
  ];
  for (const [script, ...args] of steps) {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd: example,
      env: process.env,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
const child = spawn(
  process.execPath,
  [
    resolve(root, 'tests/node_modules/@playwright/test/cli.js'),
    'test',
    testFilter,
    '--config',
    resolve(root, 'tests/playwright.config.ts'),
  ],
  {
    cwd: root,
    env: {
      ...process.env,
      CSSX_VISUAL_FRAMEWORK: framework,
      CSSX_VISUAL_MODE: mode,
    },
    stdio: 'inherit',
  },
);
child.once('error', (error) => {
  throw error;
});
child.once('exit', (code) => process.exit(code ?? 1));
