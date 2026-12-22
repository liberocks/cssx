import { transformSync } from '@babel/core';
import * as compiler from '@cssxio/compiler';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import cssxPlugin from '../../packages/babel-plugin/dist/index.js';
import './assert-compiler-build.mjs';
import { createBenchmarkRunId, percentile, writeBenchmarkReport } from './shared.mjs';
import { createWorkload, WORKLOAD_VARIANT_NAMES, WORKLOAD_VARIANTS } from './workload.mjs';

const repositoryRoot = resolve(import.meta.dirname, '../..');
const nativeRequire = createRequire(resolve(repositoryRoot, 'packages/compiler-native/package.json'));
const native = nativeRequire('./index.cjs');
const stageModules = await loadStageModules();
const runId = process.env.CSSX_BENCHMARK_RUN_ID ?? createBenchmarkRunId();

const requestedVariants = process.argv.slice(2);
const variants = requestedVariants.length > 0 ? requestedVariants : ['small', 'large'];
for (const variant of variants) {
  if (!WORKLOAD_VARIANTS[variant]) {
    throw new Error(`Unknown workload "${variant}". Choose: ${WORKLOAD_VARIANT_NAMES.join(', ')}.`);
  }
}

const results = [];
for (const variant of variants) {
  results.push(await profileWorkload(variant));
}

console.table(
  results.flatMap((result) =>
    Object.entries(result.stages).map(([stage, measurement]) => ({
      workload: result.workload.variant,
      stage,
      'median ms': measurement.medianMs,
      'p95 ms': measurement.p95Ms,
      'range ms': `${measurement.minMs}–${measurement.maxMs}`,
    })),
  ),
);

const reportPath = await writeBenchmarkReport({
  runId,
  suite: 'compiler-stage-profile',
  workload: { variants },
  results,
});
console.log(`Machine-readable compiler stage profile: ${reportPath}`);

async function profileWorkload(variant) {
  const workload = createWorkload(variant);
  const inputs = { $: workload.cssxStyleMap };
  const candidates = [...new Set(workload.cssxCandidates)];
  const classNames = Object.fromEntries(candidates.map((candidate, index) => [candidate, `u${index.toString(36)}`]));
  const collected = stageModules.collectStyleMapCandidates(inputs);
  const theme = compiler.parseTheme('');
  const resolvedCandidates = stageModules.compileCandidates(collected.all, theme);
  const allocator = stageModules.createClassNameAllocator();
  const identities = stageModules.createAtomIdentities(collected.all, theme, resolvedCandidates, allocator);
  const records = stageModules.createStyleMapCompositionRecords(
    collected.byMap,
    resolvedCandidates,
    identities.symbols,
  );
  const compositions = Object.values(records.styleAtomClassesByMap).flatMap((byStyle) => Object.values(byStyle));
  const plan = stageModules.planReusability(compositions, undefined, allocator);
  const allocatedNames = stageModules.allocateStyleMapClassNames(
    identities.symbols,
    identities.allocationIdentities,
    allocator,
  );
  const project = () =>
    stageModules.projectStyleRecordMaps({
      candidatesByMap: collected.byMap,
      classes: allocatedNames.classes,
      recordsByMap: records.recordsByMap,
      compositionAtomsByMap: records.compositionAtomsByMap,
      allocatedAtomClasses: allocatedNames.allocatedAtomClasses,
      plannedCompositions: plan,
    });

  const stages = {
    candidateCollection: await measure(() => stageModules.collectStyleMapCandidates(inputs)),
    themeParsing: await measure(() => compiler.parseTheme('')),
    utilityResolutionAndConflictClassification: await measure(() =>
      stageModules.compileCandidates(collected.all, theme),
    ),
    atomIdentityIr: await measure(() =>
      stageModules.createAtomIdentities(
        collected.all,
        theme,
        resolvedCandidates,
        stageModules.createClassNameAllocator(),
      ),
    ),
    conflictRecordsAndCompositionIr: await measure(() =>
      stageModules.createStyleMapCompositionRecords(collected.byMap, resolvedCandidates, identities.symbols),
    ),
    reusabilityOptimization: await measure(() =>
      stageModules.planReusability(compositions, undefined, stageModules.createClassNameAllocator()),
    ),
    classNameAllocation: await measure(() =>
      stageModules.allocateStyleMapClassNames(
        identities.symbols,
        identities.allocationIdentities,
        stageModules.createClassNameAllocator(),
      ),
    ),
    styleRecordProjection: await measure(project),
    styleRecordPipelineTotal: await measure(() => compiler.compileStyleRecords(workload.cssxStyleMap)),
    stylesheetUtilityResolutionAndEmission: await measure(() =>
      compiler.compileUtilities(candidates, (candidate) => classNames[candidate] ?? candidate),
    ),
  };

  const nativeResult = profileNative(workload);
  Object.assign(stages, nativeResult.stages);
  const memory = process.memoryUsage();
  const resourceUsage = process.resourceUsage();
  return {
    name: `${variant} compiler stages`,
    workload: {
      variant,
      componentCount: workload.componentCount,
      sourceBytes: Buffer.byteLength(workload.cssxSource),
      candidateOccurrences: workload.cssxCandidates.length,
      uniqueCandidates: candidates.length,
      styleMapInputBytes: Buffer.byteLength(JSON.stringify(workload.cssxStyleMap)),
    },
    native: nativeResult.metadata,
    reference: nativeResult.reference,
    stages,
    processMemory: {
      heapUsedBytesAfterProfile: memory.heapUsed,
      rssBytesAfterProfile: memory.rss,
      processMaximumRssBytes: resourceUsage.maxRSS * 1024,
    },
  };
}

function profileNative(workload) {
  if (!native || typeof native.analyzeCssxModule !== 'function') {
    return { metadata: { available: false }, stages: { nativeAnalysisAndBoundary: unavailableMeasurement() } };
  }

  const filename = 'components.tsx';
  const source = workload.cssxSource;
  const analysis = native.analyzeCssxModule(source, filename, '@cssxio/cssx');
  const styles = analysis.styles;
  const replacements = styles.map(({ name }) => ({ name, replacement: JSON.stringify({ className: name }) }));
  const directCalls = native.findCssxCalls(source, filename, '@cssxio/cssx');
  const convertedCalls = analysis.getCalls();
  const reference = transformReference(source, 'components.jsx');
  const nativeUtilities = [
    ...new Set(styles.flatMap(({ utilities }) => compiler.splitCandidateList(utilities))),
  ].sort();
  const referenceUtilities = Object.keys(reference.metadata.cssx?.candidates ?? {}).sort();
  const nativeStyleMap = Object.fromEntries(styles.map(({ name, utilities }) => [name, utilities]));
  const nativeClasses = Object.entries(compiler.compileStyleRecords(nativeStyleMap).classes).sort(compareEntries);
  const referenceClasses = Object.entries(reference.metadata.cssx?.candidates ?? {}).sort(compareEntries);
  if (
    !analysis.fastStaticCreate ||
    styles.length !== workload.componentCount ||
    directCalls.length !== convertedCalls.length ||
    JSON.stringify(directCalls) !== JSON.stringify(convertedCalls) ||
    JSON.stringify(nativeUtilities) !== JSON.stringify(referenceUtilities) ||
    JSON.stringify(nativeClasses) !== JSON.stringify(referenceClasses)
  ) {
    throw new Error(`Native and Babel reference output differs for the supported ${workload.variant} workload.`);
  }
  const replacedSource = analysis.replaceCalls(replacements);
  if (replacedSource.includes('cssx.create') || replacedSource.includes('cssx.props')) {
    throw new Error(`Native replacement left CSSX calls in the ${workload.variant} workload.`);
  }

  const unsupportedSource = `${source}\nconst dynamicUtilities = loadUtilities();\nconst dynamicClass = cssx.sx(dynamicUtilities);\n`;
  const unsupportedCalls = native.findCssxCalls(unsupportedSource, filename, '@cssxio/cssx');
  const unsupportedSx = unsupportedCalls.find((call) => call.entryPoint === 'sx');
  const unsupportedAnalysis = native.analyzeCssxModule(unsupportedSource, filename, '@cssxio/cssx');
  const unsupportedReference = transformReference(unsupportedSource, 'components.jsx');
  if (
    !unsupportedSx ||
    unsupportedSx.staticSx ||
    unsupportedAnalysis.fastStaticCreate ||
    unsupportedReference.metadata.cssx?.diagnostics?.length ||
    !unsupportedReference.code?.includes('cssx.sx(dynamicUtilities)')
  ) {
    throw new Error('Native analysis must mark unsupported dynamic utility input for the fallback path.');
  }
  const invalidSource = `${source}\nconst invalid = ;\n`;
  let nativeInvalidDiagnostic;
  try {
    native.analyzeCssxModule(invalidSource, filename, '@cssxio/cssx');
  } catch (error) {
    nativeInvalidDiagnostic = String(error);
  }
  let babelInvalidDiagnostic;
  try {
    transformReference(invalidSource, 'components.jsx');
  } catch (error) {
    babelInvalidDiagnostic = error;
  }
  const babelOffset = babelInvalidDiagnostic?.loc?.index;
  if (
    !nativeInvalidDiagnostic ||
    !babelInvalidDiagnostic ||
    babelInvalidDiagnostic.reasonCode !== 'UnexpectedToken' ||
    babelOffset === undefined ||
    !nativeInvalidDiagnostic.includes(`start: ${babelOffset}`)
  ) {
    throw new Error('Native and Babel reference parsers must report malformed source at the same offset.');
  }

  return {
    metadata: {
      available: true,
      backend: native.backend(),
      fastStaticCreate: analysis.fastStaticCreate,
      callCount: convertedCalls.length,
      styleCount: styles.length,
      unsupportedDynamicSxFallsBack: true,
      malformedSourceDiagnostics: {
        native: nativeInvalidDiagnostic,
        babel: {
          code: babelInvalidDiagnostic.code,
          reasonCode: babelInvalidDiagnostic.reasonCode,
          offset: babelOffset,
          line: babelInvalidDiagnostic.loc.line,
          column: babelInvalidDiagnostic.loc.column,
        },
        sameOffset: true,
      },
    },
    reference: {
      backend: 'Babel JavaScript plugin',
      supportedUtilitiesMatch: true,
      supportedUtilityCount: nativeUtilities.length,
      compiledClassNamesMatch: true,
      compiledCandidateCount: nativeClasses.length,
      unsupportedDynamicSxPreserved: true,
      unsupportedDiagnosticCount: unsupportedReference.metadata.cssx?.diagnostics?.length ?? 0,
    },
    stages: {
      referenceBabelTransform: measureSync(() => transformReference(source, 'components.jsx')),
      nativeParseSemanticAnalysisAndVisitor: measureSync(() =>
        native.analyzeCssxModule(source, filename, '@cssxio/cssx'),
      ),
      nativeCallConversionWithPositions: measureSync(() => native.findCssxCalls(source, filename, '@cssxio/cssx')),
      nativeRetainedAnalysisGetCalls: measureSync(() => analysis.getCalls()),
      nativeRetainedAnalysisMetadataTransfer: measureSync(() => {
        void analysis.styles;
        void analysis.usedStyleNames;
        void analysis.removableImports;
      }),
      nativeSourceReplacement: measureSync(() => analysis.replaceCalls(replacements)),
      nativeParseAndJavaScriptBoundaryTotal: measureSync(() => {
        const result = native.analyzeCssxModule(source, filename, '@cssxio/cssx');
        void result.getCalls();
        void result.styles;
        void result.usedStyleNames;
        void result.removableImports;
        result.replaceCalls(replacements);
      }),
    },
  };
}

function transformReference(source, filename) {
  const result = transformSync(source, {
    babelrc: false,
    configFile: false,
    filename,
    parserOpts: { sourceType: 'module' },
    plugins: [[cssxPlugin, { mode: 'production' }]],
  });
  if (!result?.code) throw new Error('Babel reference transform returned no output.');
  return result;
}

function compareEntries([left], [right]) {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function measure(operation, warmups = 5, iterations = 15) {
  return summarize(await collectSamples(operation, warmups, iterations));
}

function measureSync(operation, warmups = 5, iterations = 15) {
  const samples = [];
  for (let index = 0; index < warmups; index++) operation();
  for (let index = 0; index < iterations; index++) {
    const started = performance.now();
    operation();
    samples.push(performance.now() - started);
  }
  return summarize(samples);
}

async function collectSamples(operation, warmups, iterations) {
  for (let index = 0; index < warmups; index++) await operation();
  const samples = [];
  for (let index = 0; index < iterations; index++) {
    const started = performance.now();
    await operation();
    samples.push(performance.now() - started);
  }
  return samples;
}

function summarize(samples) {
  const sortedSamples = [...samples].sort((left, right) => left - right);
  return {
    iterations: sortedSamples.length,
    medianMs: round(sortedSamples[Math.floor(sortedSamples.length / 2)] ?? 0),
    p95Ms: round(percentile(sortedSamples, 0.95)),
    minMs: round(sortedSamples[0] ?? 0),
    maxMs: round(sortedSamples.at(-1) ?? 0),
    samplesMs: sortedSamples.map(round),
  };
}

function round(value) {
  return Number(value.toFixed(3));
}

function unavailableMeasurement() {
  return { iterations: 0, medianMs: null, p95Ms: null, minMs: null, maxMs: null, samplesMs: [] };
}

async function loadStageModules() {
  const entry = [
    "export { collectStyleMapCandidates } from './packages/compiler/src/composition/collect-style-map-candidates.ts';",
    "export { compileCandidates } from './packages/compiler/src/compiler/compile-candidates.ts';",
    "export { parseTheme } from './packages/compiler/src/theme/theme.ts';",
    "export { createClassNameAllocator } from './packages/compiler/src/atoms/class-name-allocator.ts';",
    "export { createAtomIdentities } from './packages/compiler/src/atoms/create-atom-identities.ts';",
    "export { createStyleMapCompositionRecords } from './packages/compiler/src/composition/create-style-map-composition-records.ts';",
    "export { planReusability } from './packages/compiler/src/composition/plan-reusability.ts';",
    "export { allocateStyleMapClassNames } from './packages/compiler/src/atoms/allocate-style-map-class-names.ts';",
    "export { projectStyleRecordMaps } from './packages/compiler/src/composition/project-style-record-maps.ts';",
  ].join('\n');
  const bundle = await build({
    stdin: { contents: entry, resolveDir: repositoryRoot, sourcefile: 'compiler-stage-profile.ts', loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
  });
  const output = bundle.outputFiles[0]?.text;
  if (!output) throw new Error('Could not bundle internal compiler stages for profiling.');
  return import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`);
}
