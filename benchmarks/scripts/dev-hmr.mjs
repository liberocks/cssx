import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBenchmarkRunId, writeBenchmarkReport } from './shared.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const runId = createBenchmarkRunId();
process.env.CSSX_BENCHMARK_RUN_ID = runId;

const { error, stdout, stderr } = await new Promise((resolveResult) => {
  execFile(
    process.execPath,
    [
      resolve(repositoryRoot, 'node_modules/vitest/vitest.mjs'),
      'run',
      '--maxWorkers=1',
      'packages/unplugin/src/transforms/project-scan.integration.test.ts',
      '-t',
      'measures 30 warm cached edits',
      '--reporter=verbose',
    ],
    {
      cwd: repositoryRoot,
      env: { ...process.env, npm_lifecycle_event: 'benchmark:dev-hmr' },
      maxBuffer: 16 * 1024 * 1024,
    },
    (commandError, commandStdout, commandStderr) => {
      resolveResult({ error: commandError, stdout: commandStdout, stderr: commandStderr });
    },
  );
});

process.stdout.write(stdout);
process.stderr.write(stderr);
if (error) {
  throw new Error(stderr || error.message);
}

const output = `${stdout}\n${stderr}`;
const resultText = output.match(/CSSX_BENCHMARK_RESULT:(\{[^\r\n]+\})/)?.[1];
if (!resultText) {
  throw new Error('The development HMR benchmark did not return its machine-readable result.');
}
const result = JSON.parse(resultText);
if (result.workload?.warmEdits !== 30 || result.samplesMs?.length !== 30) {
  throw new Error('The development HMR benchmark must retain all 30 warm edit measurements.');
}

const reportPath = await writeBenchmarkReport({
  runId,
  suite: 'development-hmr-cached-project-scan',
  workload: result.workload,
  results: [result],
});
console.log(`Machine-readable HMR benchmark report: ${reportPath}`);
