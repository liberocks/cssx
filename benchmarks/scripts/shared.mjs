import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

/** Number of measured runs after one warm-up run. */
export const ITERATIONS = 15;
const GZIP_OPTIONS = Object.freeze({ level: 6 });
const BROTLI_OPTIONS = Object.freeze({ params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RESULTS_DIRECTORY = 'docs/roadmap';

/** Creates an identifier shared by all child runners in one benchmark command. */
export function createBenchmarkRunId() {
  return `${new Date().toISOString().replaceAll(/[^0-9A-Za-z]+/g, '-')}-${process.pid}`;
}

/** Runs a benchmark and reports median elapsed time plus final artifact sizes. */
export async function measure(name, run, validate) {
  const warmupOutput = await run();
  await validate(warmupOutput);
  const canonicalOutput = serializeArtifacts(warmupOutput);
  const samples = [];
  const peakMemory = { rssBytes: 0, heapUsedBytes: 0 };
  const sampleMemory = () => {
    const memory = process.memoryUsage();
    peakMemory.rssBytes = Math.max(peakMemory.rssBytes, memory.rss);
    peakMemory.heapUsedBytes = Math.max(peakMemory.heapUsedBytes, memory.heapUsed);
  };
  sampleMemory();
  const memoryMonitor = setInterval(sampleMemory, 10);
  let output = warmupOutput;
  try {
    for (let index = 0; index < ITERATIONS; index++) {
      const started = performance.now();
      output = await run();
      samples.push(performance.now() - started);
      sampleMemory();
      if (serializeArtifacts(output) !== canonicalOutput) {
        throw new Error(`${name} produced non-deterministic output.`);
      }
    }
  } finally {
    clearInterval(memoryMonitor);
  }
  samples.sort((left, right) => left - right);
  const artifacts = artifactSizes(output);
  const runId = process.env.CSSX_BENCHMARK_RUN_ID ?? createBenchmarkRunId();
  return {
    name,
    median: samples[Math.floor(samples.length / 2)] ?? 0,
    p95: percentile(samples, 0.95),
    samples,
    peakMemory,
    rawArtifacts: await writeRawArtifacts(name, output, runId),
    ...artifacts,
  };
}

/** Prints benchmark results in the common table format. */
export function printResults(results) {
  console.table(
    results.map((result) => ({
      benchmark: result.name,
      'median ms': Number(result.median.toFixed(3)),
      'p95 ms': Number((result.p95 ?? result.median).toFixed(3)),
      'JS bytes': result.js.bytes,
      'JS gzip bytes': result.js.gzip,
      'JS Brotli bytes': result.js.brotli,
      'CSS bytes': result.css.bytes,
      'CSS gzip bytes': result.css.gzip,
      'CSS Brotli bytes': result.css.brotli,
      'total gzip bytes': result.gzip,
      'total Brotli bytes': result.brotli,
    })),
  );
}

/** Writes one machine-readable record with raw outputs and exact tool versions. */
export async function writeBenchmarkReport({ runId, suite, results, workload }) {
  const outputDirectory = resolve(REPOSITORY_ROOT, process.env.CSSX_BENCHMARK_RESULTS_DIR ?? RESULTS_DIRECTORY);
  const parityPath = resolve(REPOSITORY_ROOT, RESULTS_DIRECTORY, 'benchmark-parity.json');
  let parity;
  try {
    parity = JSON.parse(await readFile(parityPath, 'utf8'));
  } catch {
    throw new Error(
      `Missing browser parity evidence at ${relative(REPOSITORY_ROOT, parityPath)}. Run pnpm test:benchmark-parity first.`,
    );
  }
  if (parity.status !== 'passed' || parity.browser?.name !== 'chromium' || !parity.browser.version) {
    throw new Error(`Browser parity evidence is incomplete at ${relative(REPOSITORY_ROOT, parityPath)}.`);
  }

  const lockfile = await readFile(resolve(REPOSITORY_ROOT, 'pnpm-lock.yaml'));
  const packageVersions = await readPackageVersions([
    'packages/cssx/package.json',
    'packages/compiler/package.json',
    'packages/babel-plugin/package.json',
    'benchmarks/package.json',
    'benchmarks/cssx/node_modules/vite/package.json',
    'benchmarks/node_modules/tailwindcss/package.json',
    'benchmarks/node_modules/@stylexjs/stylex/package.json',
    'benchmarks/node_modules/styled-components/package.json',
    'tests/node_modules/@playwright/test/package.json',
  ]);
  const pnpmUserAgent = process.env.npm_config_user_agent ?? '';
  const pnpmVersion = pnpmUserAgent.match(/(?:^|\s)pnpm\/([^\s]+)/)?.[1] ?? 'unknown';
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
  }).trim();
  const report = {
    schemaVersion: 1,
    runId,
    generatedAt: new Date().toISOString(),
    suite,
    source: {
      gitCommit: commit,
      pnpmLockSha256: createHash('sha256').update(lockfile).digest('hex'),
    },
    environment: {
      node: process.version,
      pnpm: pnpmVersion,
      platform: process.platform,
      architecture: os.arch(),
      operatingSystem: os.release(),
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
      cpuCount: os.cpus().length,
    },
    versions: {
      ...packageVersions,
      browser: `${parity.browser.name} ${parity.browser.version}`,
    },
    parity,
    ...(workload ? { workload } : {}),
    results,
  };
  await mkdir(outputDirectory, { recursive: true });
  const reportPath = resolve(outputDirectory, `benchmark-results-${runId}.json`);
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  return relative(REPOSITORY_ROOT, reportPath);
}

/** Bundles and minifies JavaScript so every final-build artifact uses one optimizer. */
export async function bundleJavaScript(source, resolveDir = process.cwd()) {
  const result = await build({
    stdin: {
      contents: source,
      sourcefile: 'components.js',
      resolveDir,
    },
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
  });
  const output = result.outputFiles[0];
  if (!output) {
    throw new Error('Bundler produced no JavaScript output.');
  }
  return output.text;
}

/** Minifies CSS through the same pinned final-output optimizer used by every runner. */
export async function bundleCss(source, resolveDir = process.cwd()) {
  const result = await build({
    stdin: {
      contents: source,
      sourcefile: 'styles.css',
      loader: 'css',
      resolveDir,
    },
    minify: true,
    write: false,
  });
  const output = result.outputFiles[0];
  if (!output) {
    throw new Error('CSS optimizer produced no output.');
  }
  return output.text;
}

/** Computes a percentile from an already sorted, non-empty sample list. */
export function percentile(sortedSamples, fraction) {
  if (sortedSamples.length === 0) return 0;
  const index = Math.min(sortedSamples.length - 1, Math.ceil(fraction * sortedSamples.length) - 1);
  return sortedSamples[index] ?? 0;
}

async function readPackageVersions(packagePaths) {
  const versions = {};
  for (const packagePath of packagePaths) {
    const manifest = JSON.parse(await readFile(resolve(REPOSITORY_ROOT, packagePath), 'utf8'));
    versions[manifest.name] = manifest.version;
  }
  return versions;
}

async function writeRawArtifacts(name, output, runId) {
  const directory = resolve(
    REPOSITORY_ROOT,
    process.env.CSSX_BENCHMARK_ARTIFACTS_DIR ?? `${RESULTS_DIRECTORY}/benchmark-artifacts`,
    runId,
  );
  const artifactName = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  const files = {};
  for (const kind of ['js', 'css']) {
    const content = output[kind];
    if (typeof content !== 'string' || content.length === 0) continue;
    const fileName = `${artifactName}.${kind}`;
    const filePath = resolve(directory, fileName);
    await mkdir(directory, { recursive: true });
    await writeFile(filePath, content);
    files[kind] = relative(REPOSITORY_ROOT, filePath);
  }
  return files;
}

/** Serializes named build artifacts in a stable form for equality checks. */
function serializeArtifacts(artifacts) {
  return JSON.stringify(artifacts);
}

/** Measures each artifact independently because applications serve them separately. */
function artifactSizes(artifacts) {
  const js = artifacts.js ?? '';
  const css = artifacts.css ?? '';
  const jsGzip = js ? gzipSync(js, GZIP_OPTIONS).byteLength : 0;
  const cssGzip = css ? gzipSync(css, GZIP_OPTIONS).byteLength : 0;
  const jsBrotli = js ? brotliCompressSync(js, BROTLI_OPTIONS).byteLength : 0;
  const cssBrotli = css ? brotliCompressSync(css, BROTLI_OPTIONS).byteLength : 0;
  return {
    js: { bytes: Buffer.byteLength(js), gzip: jsGzip, brotli: jsBrotli },
    css: { bytes: Buffer.byteLength(css), gzip: cssGzip, brotli: cssBrotli },
    gzip: jsGzip + cssGzip,
    brotli: jsBrotli + cssBrotli,
  };
}

/** Runs an individual benchmark when its module is executed directly. */
export function isDirectExecution(moduleUrl) {
  return process.argv[1] === new URL(moduleUrl).pathname;
}
