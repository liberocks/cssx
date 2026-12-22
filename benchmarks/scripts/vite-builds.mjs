import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import { createBenchmarkRunId, percentile, writeBenchmarkReport } from './shared.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = resolve(root, '..');
const gzipOptions = Object.freeze({ level: 6 });
const brotliOptions = Object.freeze({ params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
const projects = [
  { name: 'CSSX native', directory: 'cssx', stylesheet: 'cssx.css', native: true },
  { name: 'CSSX before Rust rewrite', directory: 'cssx', stylesheet: 'cssx.css', native: false, legacyNames: true },
  { name: 'Effect UI', directory: 'effect-ui', stylesheet: 'cssx.css' },
  { name: 'Tailwind', directory: 'tailwind' },
  { name: 'styled-components', directory: 'styled-components' },
  { name: 'StyleX', directory: 'stylex' },
];
const measuredBuilds = 20;
const runId = process.env.CSSX_BENCHMARK_RUN_ID ?? createBenchmarkRunId();
process.env.CSSX_BENCHMARK_RUN_ID = runId;
process.env.CSSX_BUILD_ID ??= runId;

const results = [];
for (const project of projects) {
  results.push(await buildProject(project));
}

console.log('Vite initial-route build size');
console.table(
  results.map((result) => ({
    Framework: result.name,
    'Warm build median': `${result.duration.toFixed(0)} ms`,
    'Warm build p95': `${result.p95.toFixed(0)} ms`,
    'Warm build range': `${(result.samples[0] ?? 0).toFixed(0)}–${(result.samples.at(-1) ?? 0).toFixed(0)} ms`,
    'Route payload raw': `${result.routePayload.bytes.toLocaleString()} B`,
    'Route payload gzip': `${result.routePayload.gzip.toLocaleString()} B`,
    'Route payload Brotli': `${result.routePayload.brotli.toLocaleString()} B`,
    'HTML raw / gzip / Brotli': `${result.html.bytes.toLocaleString()} / ${result.html.gzip.toLocaleString()} / ${result.html.brotli.toLocaleString()} B`,
    'JS gzip': `${result.js.gzip.toLocaleString()} B`,
    'JS Brotli': `${result.js.brotli.toLocaleString()} B`,
    'CSS raw': `${result.css.bytes.toLocaleString()} B`,
    'CSS gzip': `${result.css.gzip.toLocaleString()} B`,
    'CSS Brotli': `${result.css.brotli.toLocaleString()} B`,
    'Peak process-tree RSS': `${(result.peakMemory.processTreeRssBytes / 1048576).toFixed(1)} MB`,
  })),
);
const nativeCssx = results.find((result) => result.name === 'CSSX native');
const previousCssx = results.find((result) => result.name === 'CSSX before Rust rewrite');
const tailwind = results.find((result) => result.name === 'Tailwind');
if (!nativeCssx || !previousCssx || !tailwind) {
  throw new Error('CSSX native, pre-rewrite CSSX, and Tailwind size results are required.');
}
for (const baseline of [previousCssx, tailwind]) {
  if (nativeCssx.css.gzip >= baseline.css.gzip) {
    throw new Error(
      `Native CSSX CSS (${nativeCssx.css.gzip} B gzip) must be smaller than ${baseline.name} (${baseline.css.gzip} B gzip).`,
    );
  }
  const rawDifference = ((nativeCssx.css.bytes - baseline.css.bytes) / baseline.css.bytes) * 100;
  const gzipReduction = ((baseline.css.gzip - nativeCssx.css.gzip) / baseline.css.gzip) * 100;
  const rawComparison =
    rawDifference <= 0 ? `${Math.abs(rawDifference).toFixed(1)}% smaller` : `${rawDifference.toFixed(1)}% larger`;
  console.log(
    `Native CSSX CSS is ${rawComparison} raw and ${gzipReduction.toFixed(1)}% smaller gzip than ${baseline.name}.`,
  );
}
const rawTargetReduction = ((previousCssx.css.bytes - nativeCssx.css.bytes) / previousCssx.css.bytes) * 100;
console.log(
  `10% pre-rewrite raw CSS reduction target: ${rawTargetReduction >= 10 ? 'met' : 'not met'} (${rawTargetReduction.toFixed(1)}%).`,
);
const reportPath = await writeBenchmarkReport({
  runId,
  suite: 'vite-initial-route-build',
  workload: { componentCount: 2_000, componentCopies: 100, measuredBuilds },
  results,
});
console.log(`Machine-readable Vite benchmark report: ${reportPath}`);

async function buildProject(project) {
  const directory = resolve(root, project.directory);
  const environment = {
    ...(project.native === undefined ? {} : { CSSX_DISABLE_NATIVE_COMPILER: project.native ? '0' : '1' }),
    ...(project.native ? { CSSX_REQUIRE_NATIVE_COMPILER: '1' } : {}),
    ...(project.legacyNames ? { CSSX_BENCHMARK_LEGACY_NAMES: '1' } : {}),
  };
  const memoryMonitor = startMemoryMonitor();
  const samples = [];
  let peakMemory;
  try {
    await run(process.execPath, [resolve(root, 'scripts/generate-vite-corpus.mjs'), project.directory], directory);
    await buildProjectOnce(directory, environment);
    for (let index = 0; index < measuredBuilds; index += 1) {
      const started = performance.now();
      await buildProjectOnce(directory, environment);
      samples.push(performance.now() - started);
    }
  } finally {
    peakMemory = await memoryMonitor.stop();
  }
  samples.sort((left, right) => left - right);
  const duration = samples[Math.floor(samples.length / 2)] ?? 0;
  return {
    name: project.name,
    duration,
    p95: percentile(samples, 0.95),
    samples,
    peakMemory,
    ...(await inspectBuild(project, directory)),
  };
}

async function buildProjectOnce(directory, environment) {
  await run(process.execPath, [resolve(directory, 'node_modules/vite/bin/vite.js'), 'build'], directory, environment);
}

async function inspectBuild(project, directory) {
  const dist = resolve(directory, 'dist');
  const manifestPath = resolve(dist, '.vite/manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const initialFiles = initialRouteFiles(manifest);

  const html = await readFile(resolve(dist, 'index.html'));
  if (project.stylesheet) {
    if (!html.toString('utf8').includes(`href="/${project.stylesheet}"`)) {
      throw new Error(`${project.name} build does not link ${project.stylesheet} from index.html.`);
    }
    initialFiles.add(project.stylesheet);
  }

  const outputFiles = await filesIn(dist);
  const deliveryAssets = outputFiles.filter((file) => /\.(?:css|js)$/.test(file));
  const unexpectedAssets = deliveryAssets.filter((file) => !initialFiles.has(file));
  if (unexpectedAssets.length > 0) {
    throw new Error(`${project.name} emitted non-initial assets: ${unexpectedAssets.join(', ')}.`);
  }

  const assets = [
    { file: 'index.html', source: html },
    ...(await Promise.all(
      [...initialFiles].sort().map(async (file) => ({ file, source: await readFile(resolve(dist, file)) })),
    )),
  ];
  const js = summarize(assets.filter(({ file }) => extname(file) === '.js'));
  const css = summarize(assets.filter(({ file }) => extname(file) === '.css'));
  const htmlSummary = summarize(assets.filter(({ file }) => extname(file) === '.html'));
  if (js.bytes === 0 || css.bytes === 0) {
    throw new Error(`${project.name} must emit non-empty JavaScript and CSS initial-route assets.`);
  }
  const routePayload = combineSizes([htmlSummary, js, css]);
  return {
    html: htmlSummary,
    js,
    css,
    routePayload,
    rawArtifacts: await retainAssets(project, assets),
  };
}

async function retainAssets(project, assets) {
  const artifactRoot = resolve(
    repositoryRoot,
    process.env.CSSX_BENCHMARK_ARTIFACTS_DIR ?? 'docs/roadmap/benchmark-artifacts',
    runId,
    'vite',
    project.name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-|-$/g, ''),
  );
  const retained = [];
  for (const { file, source } of assets) {
    const destination = resolve(artifactRoot, file);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, source);
    retained.push({
      source: file,
      path: relative(repositoryRoot, destination),
      bytes: source.byteLength,
      sha256: createHash('sha256').update(source).digest('hex'),
    });
  }
  return retained;
}

function initialRouteFiles(manifest) {
  const entry = manifest['index.html'];
  if (!entry?.file) {
    throw new Error('Vite manifest is missing the index.html entry.');
  }
  const files = new Set();
  const visit = (name) => {
    const chunk = manifest[name];
    if (!chunk || files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const css of chunk.css ?? []) files.add(css);
    for (const imported of chunk.imports ?? []) visit(imported);
  };
  visit('index.html');
  return files;
}

function summarize(assets) {
  return assets.reduce(
    (total, { source }) => ({
      bytes: total.bytes + source.byteLength,
      gzip: total.gzip + gzipSync(source, gzipOptions).byteLength,
      brotli: total.brotli + brotliCompressSync(source, brotliOptions).byteLength,
    }),
    { bytes: 0, gzip: 0, brotli: 0 },
  );
}

function combineSizes(assets) {
  return assets.reduce(
    (total, asset) => ({
      bytes: total.bytes + asset.bytes,
      gzip: total.gzip + asset.gzip,
      brotli: total.brotli + asset.brotli,
    }),
    { bytes: 0, gzip: 0, brotli: 0 },
  );
}

async function filesIn(directory, base = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return filesIn(path, base);
      return [relative(base, path)];
    }),
  );
  return files.flat();
}

function run(command, argumentsList, cwd = root, environment) {
  return new Promise((resolvePromise, reject) => {
    execFile(
      command,
      argumentsList,
      { cwd, ...(environment ? { env: { ...process.env, ...environment } } : {}) },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(stderr || stdout || error.message));
          return;
        }
        resolvePromise();
      },
    );
  });
}

function startMemoryMonitor() {
  const peak = { heapUsedBytes: 0, rssBytes: 0, processTreeRssBytes: 0 };
  const pendingSamples = new Set();
  let samplingError;
  const sample = () => {
    const memory = process.memoryUsage();
    peak.heapUsedBytes = Math.max(peak.heapUsedBytes, memory.heapUsed);
    peak.rssBytes = Math.max(peak.rssBytes, memory.rss);
    let request;
    request = processTreeRssBytes(process.pid)
      .then((bytes) => {
        peak.processTreeRssBytes = Math.max(peak.processTreeRssBytes, bytes);
      })
      .catch((error) => {
        samplingError ??= error;
      })
      .finally(() => pendingSamples.delete(request));
    pendingSamples.add(request);
  };
  sample();
  const interval = setInterval(sample, 50);
  let stopped = false;

  return {
    async stop() {
      if (stopped) return peak;
      stopped = true;
      clearInterval(interval);
      sample();
      await Promise.all(pendingSamples);
      if (samplingError) {
        throw new Error('Could not sample benchmark process-tree memory.', { cause: samplingError });
      }
      return peak;
    },
  };
}

function processTreeRssBytes(rootPid) {
  return new Promise((resolvePromise, reject) => {
    execFile('ps', ['-axo', 'pid=,ppid=,rss=,comm='], (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || error.message));
        return;
      }
      const children = new Map();
      let rootRssBytes = 0;
      for (const line of stdout.split('\n')) {
        const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
        if (!match) continue;
        const pid = Number(match[1]);
        const parentPid = Number(match[2]);
        const rssBytes = Number(match[3]) * 1024;
        const command = match[4]?.split('/').at(-1);
        if (command === 'ps') continue;
        if (pid === rootPid) rootRssBytes = rssBytes;
        const entries = children.get(parentPid) ?? [];
        entries.push({ pid, rssBytes });
        children.set(parentPid, entries);
      }
      const totalFor = (pid) =>
        (children.get(pid) ?? []).reduce((total, child) => total + child.rssBytes + totalFor(child.pid), 0);
      resolvePromise(rootRssBytes + totalFor(rootPid));
    });
  });
}
