import { compileStyleMaps, serializeCss } from '@cssxio/compiler';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import './assert-compiler-build.mjs';
import { bundleJavaScript, createBenchmarkRunId, percentile, writeBenchmarkReport } from './shared.mjs';
import { createWorkload, WORKLOAD_VARIANTS } from './workload.mjs';

const ROUTE_COUNT = 4;
const ITERATIONS = 6;
const GZIP_OPTIONS = { level: 6 };
const BROTLI_OPTIONS = { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } };
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RESULT_DIRECTORY = 'docs/roadmap/benchmark-artifacts';
const STRATEGIES = [
  { name: 'atomic reference', budget: 100, prefix: 'opt-atomic-' },
  { name: 'complete-composite reference', budget: 0, prefix: 'opt-composite-' },
  { name: 'adaptive shared fragments', budget: 'auto', prefix: 'opt-adaptive-' },
];

const variant = process.argv[2] ?? 'small';
if (!WORKLOAD_VARIANTS[variant]) {
  throw new Error(`Unknown workload "${variant}". Choose: ${Object.keys(WORKLOAD_VARIANTS).join(', ')}.`);
}

const runId = createBenchmarkRunId();
process.env.CSSX_BENCHMARK_RUN_ID = runId;
const workload = createWorkload(variant);
const routeInputs = createRouteInputs(workload.cssxStyleMap);
const strategyResults = [];
const tableRows = [];

for (const strategy of STRATEGIES) {
  const samples = [];
  let compiled;
  for (let iteration = 0; iteration <= ITERATIONS; iteration++) {
    const startedAt = performance.now();
    const output = await compileStyleMaps(routeInputs, {
      className: { variant: 'serial', prefix: strategy.prefix, suffix: '-x' },
      reusabilityBudget: strategy.budget,
    });
    const elapsedMs = performance.now() - startedAt;
    if (iteration > 0) {
      samples.push(elapsedMs);
    }
    const fingerprint = JSON.stringify({
      css: serializeCss(output.rules),
      routes: Object.fromEntries(
        Object.entries(output.styleMaps).map(([routeName, route]) => [routeName, route.styles]),
      ),
    });
    if (compiled && compiled.fingerprint !== fingerprint) {
      throw new Error(`${strategy.name} produced non-deterministic compiler output for ${variant}.`);
    }
    compiled = { output, fingerprint };
  }

  const sortedSamples = [...samples].sort((left, right) => left - right);
  const artifacts = await createArtifacts(compiled.output);
  const artifactPath = await writeArtifacts(runId, variant, strategy, artifacts);
  const result = {
    strategy: strategy.name,
    reusabilityBudget: strategy.budget,
    workload: {
      variant,
      componentCount: workload.componentCount,
      declarationOccurrences: workload.utilityOccurrences,
      routeCount: ROUTE_COUNT,
    },
    compilerMs: {
      samples,
      median: sortedSamples[Math.floor(sortedSamples.length / 2)] ?? 0,
      p95: percentile(sortedSamples, 0.95),
    },
    classTokens: artifacts.classTokens,
    sharedFragmentCount: artifacts.sharedFragmentCount,
    runtimeMetadataBytes: artifacts.runtimeMetadataBytes,
    assets: {
      css: measureAssets([artifacts.css]),
      html: measureAssets(artifacts.routeHtml),
      js: measureAssets(artifacts.routeJavaScript),
    },
    initialRoute: measureAssets([artifacts.css, artifacts.routeHtml[0], artifacts.routeJavaScript[0]]),
    allRoutesWithSharedCss: measureAssets([artifacts.css, ...artifacts.routeHtml, ...artifacts.routeJavaScript]),
    rawArtifacts: artifactPath,
  };
  strategyResults.push(result);
  tableRows.push({
    strategy: strategy.name,
    'compiler median ms': Number(result.compilerMs.median.toFixed(3)),
    'compiler p95 ms': Number(result.compilerMs.p95.toFixed(3)),
    'initial raw B': result.initialRoute.bytes,
    'initial gzip B': result.initialRoute.gzip,
    'initial Brotli B': result.initialRoute.brotli,
    'all routes raw B': result.allRoutesWithSharedCss.bytes,
    'all routes gzip B': result.allRoutesWithSharedCss.gzip,
    'all routes Brotli B': result.allRoutesWithSharedCss.brotli,
  });
}

console.log(`Optimizer comparison: ${variant}, ${ROUTE_COUNT} routes, ${ITERATIONS} measured iterations`);
console.table(tableRows);
const reportPath = await writeBenchmarkReport({
  runId,
  suite: 'compression-aware-optimizer-comparison',
  workload: {
    variant,
    componentCount: workload.componentCount,
    declarationOccurrences: workload.utilityOccurrences,
    routeCount: ROUTE_COUNT,
    iterations: ITERATIONS,
    comparedStrategies: STRATEGIES.map(({ name, budget }) => ({ name, reusabilityBudget: budget })),
  },
  results: strategyResults,
});
console.log(`Machine-readable benchmark report: ${reportPath}`);

function createRouteInputs(styleMap) {
  const routes = Array.from({ length: ROUTE_COUNT }, (_, index) => [`route${index}`, {}]);
  const routeEntries = Object.fromEntries(routes);
  let styleIndex = 0;
  for (const [name, utilities] of Object.entries(styleMap)) {
    const routeName = `route${styleIndex % ROUTE_COUNT}`;
    routeEntries[routeName][name] = utilities;
    styleIndex++;
  }
  return routeEntries;
}

async function createArtifacts(output) {
  const css = serializeCss(output.rules);
  const routeStyles = Object.entries(output.styleMaps).map(([routeName, route]) => ({
    routeName,
    styles: route.styles,
  }));
  const routeHtml = routeStyles.map(({ styles }) =>
    Object.values(styles)
      .map((style) => `<div class="${escapeHtmlAttribute(style.c)}"></div>`)
      .join(''),
  );
  const routeJavaScript = await Promise.all(
    routeStyles.map(({ styles }) => bundleJavaScript(`export const styles=${JSON.stringify(styles)};`)),
  );
  const classTokens = routeStyles.reduce(
    (total, { styles }) =>
      total + Object.values(styles).reduce((count, style) => count + (style.c ? style.c.split(' ').length : 0), 0),
    0,
  );
  const sharedFragments = new Set(Object.values(output.styleMaps).flatMap((route) => Object.keys(route.composites)));
  const runtimeMetadataBytes = routeStyles.reduce(
    (total, { styles }) => total + Buffer.byteLength(JSON.stringify(styles)),
    0,
  );

  return {
    css,
    routeHtml,
    routeJavaScript,
    classTokens,
    sharedFragmentCount: sharedFragments.size,
    runtimeMetadataBytes,
  };
}

function measureAssets(assets) {
  const totals = { bytes: 0, gzip: 0, brotli: 0 };
  for (const asset of assets) {
    const bytes = Buffer.from(asset ?? '');
    totals.bytes += bytes.byteLength;
    totals.gzip += gzipSync(bytes, GZIP_OPTIONS).byteLength;
    totals.brotli += brotliCompressSync(bytes, BROTLI_OPTIONS).byteLength;
  }
  return totals;
}

async function writeArtifacts(id, workloadName, strategy, artifacts) {
  const directory = resolve(REPOSITORY_ROOT, RESULT_DIRECTORY, id, `${workloadName}-${strategy.prefix}`);
  await mkdir(directory, { recursive: true });
  const files = { css: 'shared.css' };
  await writeFile(resolve(directory, files.css), artifacts.css);
  for (let index = 0; index < ROUTE_COUNT; index++) {
    files[`route${index}Html`] = `route-${index}.html`;
    files[`route${index}JavaScript`] = `route-${index}.js`;
    await writeFile(resolve(directory, files[`route${index}Html`]), artifacts.routeHtml[index] ?? '');
    await writeFile(resolve(directory, files[`route${index}JavaScript`]), artifacts.routeJavaScript[index] ?? '');
  }
  return Object.fromEntries(
    Object.entries(files).map(([key, fileName]) => [
      key,
      `${RESULT_DIRECTORY}/${id}/${workloadName}-${strategy.prefix}/${fileName}`,
    ]),
  );
}

function escapeHtmlAttribute(value) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
