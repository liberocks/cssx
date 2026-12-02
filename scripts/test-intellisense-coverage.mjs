import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vitest = path.join(root, 'node_modules/vitest/vitest.mjs');
const modules = [
  ['catalog-documentation', 'catalog-documentation'],
  ['candidate-syntax', 'candidate-syntax'],
  ['catalog-entries', 'catalog-entries'],
  ['color-utils', 'color-utils'],
  ['create-completion-item', 'create-completion-item'],
  ['is-cssx-string', 'is-cssx-string'],
  ['activate', 'activate', 'project-editor.integration'],
  ['provide-color', 'provide-color'],
  ['provide-completion-items', 'provide-completion-items'],
  ['provide-diagnostics', 'provide-diagnostics'],
  ['provide-hover', 'provide-hover'],
  ['provide-code-actions', 'provide-code-actions'],
  ['project-resolver', 'project-resolver'],
  ['project-context-manager', 'project-context-manager'],
];

for (const [moduleName, testName, integrationTest] of modules) {
  const source = `packages/intellisense/src/${moduleName}.js`;
  const tests = [testName, integrationTest].filter(Boolean).map((name) => `packages/intellisense/src/${name}.test.ts`);
  const result = spawnSync(
    process.execPath,
    [vitest, 'run', '--coverage', '--maxWorkers=1', `--coverage.include=${source}`, ...tests],
    {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, CSSX_INTELLISENSE_COVERAGE: '1' },
    },
  );

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
