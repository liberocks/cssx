import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

import { frameworks } from '../shared/frameworks.js';

const root = resolve(import.meta.dirname, '../..');
const tests = resolve(root, 'tests');
const update = process.argv.includes('--update') || process.env.CSSX_UPDATE_SNAPSHOTS === '1';
const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

const run = (arguments_, env = {}) => {
  const result = spawnSync(command, arguments_, {
    cwd: tests,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

run(['--dir', '..', 'build:packages']);

run([
  'exec',
  'playwright',
  'test',
  'html',
  '--config',
  'playwright.config.ts',
  ...(update ? ['--update-snapshots'] : []),
]);

run([
  'exec',
  'playwright',
  'test',
  'coverage',
  '--config',
  'playwright.config.ts',
  ...(update ? ['--update-snapshots'] : []),
]);

run(['exec', 'playwright', 'test', 'motion', '--config', 'playwright.config.ts']);

run(['exec', 'playwright', 'test', 'hmr/adapters-performance.spec.ts', '--config', 'playwright.config.ts']);

for (const framework of frameworks) {
  const modes = ['hybrid', 'effect-ui-ssr'].includes(framework) ? ['production'] : ['development', 'production'];
  for (const mode of modes) {
    const bundlers = framework === 'next' ? ['webpack', 'turbopack'] : [undefined];
    for (const bundler of bundlers) {
      const env = {
        CSSX_VISUAL_FRAMEWORK: framework,
        CSSX_VISUAL_MODE: mode,
        ...(bundler ? { CSSX_NEXT_BUNDLER: bundler } : {}),
      };
      if (framework === 'effect-ui-ssr') {
        run(['exec', 'node', resolve(root, 'tests/scripts/run-framework-test.mjs'), framework, mode], env);
        continue;
      }
      const testTargets = [framework === 'effect-ui' ? 'effect-ui/' : framework];
      if (framework === 'next' && mode === 'development') testTargets.push('e2e/next-startup.spec.ts');
      const arguments_ = ['exec', 'playwright', 'test', ...testTargets, '--config', 'playwright.config.ts'];
      if (update) arguments_.push('--update-snapshots');
      run(arguments_, env);
    }
  }
}
