import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const COMPARED_ENVIRONMENT_FIELDS = [
  'platform',
  'architecture',
  'operatingSystem',
  'cpuModel',
  'cpuCount',
  'node',
  'pnpm',
];
const MINIMUM_TIMING_SAMPLES = 20;

/** Compares same-suite benchmark reports using the baseline's measured timing spread. */
export function compareBenchmarkReports(baseline, candidate) {
  const issues = validateComparableReports(baseline, candidate);
  if (issues.length > 0) return { compatible: false, issues, comparisons: [] };

  const baselineResults = indexResults(baseline, issues, 'baseline');
  const candidateResults = indexResults(candidate, issues, 'candidate');
  if (issues.length > 0) return { compatible: false, issues, comparisons: [] };
  const comparisons = [];
  for (const [key, candidateResult] of candidateResults) {
    const baselineResult = baselineResults.get(key);
    if (!baselineResult) {
      issues.push(`Candidate result "${key}" has no matching baseline result.`);
      continue;
    }
    const baselineSamples = timingSamples(baselineResult);
    const candidateSamples = timingSamples(candidateResult);
    if (baselineSamples.length < MINIMUM_TIMING_SAMPLES || candidateSamples.length < MINIMUM_TIMING_SAMPLES) {
      issues.push(`Result "${key}" needs at least ${MINIMUM_TIMING_SAMPLES} raw timing samples in both reports.`);
      continue;
    }

    const sortedBaseline = [...baselineSamples].sort((left, right) => left - right);
    const sortedCandidate = [...candidateSamples].sort((left, right) => left - right);
    const median = percentile(sortedBaseline, 0.5);
    const baselineP95 = percentile(sortedBaseline, 0.95);
    const candidateP95 = percentile(sortedCandidate, 0.95);
    const medianAbsoluteDeviation = percentile(
      sortedBaseline.map((sample) => Math.abs(sample - median)).sort((left, right) => left - right),
      0.5,
    );
    const allowedP95 = baselineP95 + 3 * medianAbsoluteDeviation;
    comparisons.push({
      key,
      baselineMedianMs: median,
      baselineP95Ms: baselineP95,
      candidateP95Ms: candidateP95,
      baselineMadMs: medianAbsoluteDeviation,
      baselineSampleCount: baselineSamples.length,
      candidateSampleCount: candidateSamples.length,
      allowedP95Ms: allowedP95,
      passed: candidateP95 <= allowedP95,
    });
  }
  for (const key of baselineResults.keys()) {
    if (!candidateResults.has(key)) issues.push(`Baseline result "${key}" is missing from the candidate report.`);
  }
  return { compatible: issues.length === 0, issues, comparisons };
}

/** Combines repeated same-revision reports, then compares their pooled timing samples. */
export function compareBenchmarkReportGroups(baselineReports, candidateReports) {
  const baseline = combineReportGroup(baselineReports, 'baseline');
  const candidate = combineReportGroup(candidateReports, 'candidate');
  const issues = [...baseline.issues, ...candidate.issues];
  if (issues.length > 0) return { compatible: false, issues, comparisons: [] };
  return compareBenchmarkReports(baseline.report, candidate.report);
}

/** Reads one or more JSON reports per revision and compares their suite, lockfile, versions, machine, and workload. */
export async function compareBenchmarkReportFiles(baselinePath, candidatePath) {
  const baselineReports = await readReportGroup(reportPaths(baselinePath));
  const candidateReports = await readReportGroup(reportPaths(candidatePath));
  return compareBenchmarkReportGroups(baselineReports, candidateReports);
}

function validateComparableReports(baseline, candidate) {
  const issues = [];
  if (!baseline || typeof baseline !== 'object' || !candidate || typeof candidate !== 'object') {
    return ['Both inputs must be benchmark report objects.'];
  }
  if (baseline.schemaVersion !== 1 || candidate.schemaVersion !== 1) {
    issues.push('Both reports must use benchmark report schema version 1.');
  }
  if (baseline.suite !== candidate.suite) issues.push('Reports must use the same benchmark suite.');
  if (stableJson(baseline.workload) !== stableJson(candidate.workload)) {
    issues.push('Reports must use the same workload definition.');
  }
  if (!baseline.source?.pnpmLockSha256 || !candidate.source?.pnpmLockSha256) {
    issues.push('Both reports must include the pnpm lockfile hash.');
  } else if (baseline.source.pnpmLockSha256 !== candidate.source.pnpmLockSha256) {
    issues.push('Reports must use the same lockfile hash.');
  }
  if (!baseline.versions || !candidate.versions) issues.push('Both reports must include package and browser versions.');
  if (stableJson(baseline.versions) !== stableJson(candidate.versions)) {
    issues.push('Reports must use the same package and browser versions.');
  }
  for (const field of COMPARED_ENVIRONMENT_FIELDS) {
    if (!baseline.environment?.[field] || !candidate.environment?.[field]) {
      issues.push(`Both reports must include the machine profile field "${field}".`);
    } else if (baseline.environment[field] !== candidate.environment[field]) {
      issues.push(`Reports must use the same machine profile (${field} differs).`);
    }
  }
  if (!baseline.runId || !candidate.runId) issues.push('Both reports must include a runId.');
  if (
    baseline.parity?.status !== 'passed' ||
    candidate.parity?.status !== 'passed' ||
    !baseline.parity.fixture ||
    !candidate.parity.fixture
  ) {
    issues.push('Both reports must have passed browser parity evidence.');
  }
  if (
    !Array.isArray(baseline.results) ||
    baseline.results.length === 0 ||
    !Array.isArray(candidate.results) ||
    candidate.results.length === 0
  ) {
    issues.push('Both reports must contain a non-empty results array.');
  }
  if (baseline.workload === undefined || candidate.workload === undefined) {
    issues.push('Both reports must include a workload definition.');
  }
  return issues;
}

function indexResults(report, issues, label) {
  const results = new Map();
  for (const result of report.results) {
    let key;
    try {
      key = resultKey(report, result);
    } catch (error) {
      issues.push(`${label} report has an invalid result: ${error.message}`);
      continue;
    }
    if (results.has(key)) {
      issues.push(`${label} report has duplicate result "${key}".`);
      continue;
    }
    results.set(key, result);
  }
  return results;
}

function combineReportGroup(reports, label) {
  if (!Array.isArray(reports) || reports.length === 0) {
    return { issues: [`Provide at least one ${label} report.`] };
  }

  const first = reports[0];
  if (!first || typeof first !== 'object') return { issues: [`The ${label} report must be a report object.`] };
  const issues = validateComparableReports(first, first);
  const firstResults = indexResults(first, issues, label);
  const pooledSamples = new Map([...firstResults.keys()].map((key) => [key, []]));
  const runIds = new Set();

  for (const [index, report] of reports.entries()) {
    if (!report || typeof report !== 'object') {
      issues.push(`${label} report ${index + 1} must be a report object.`);
      continue;
    }
    if (index > 0) {
      issues.push(...validateComparableReports(first, report).map((issue) => `${label} reports: ${issue}`));
    }
    if (!report.runId) {
      issues.push(`${label} report ${index + 1} must include a runId.`);
    } else if (runIds.has(report.runId)) {
      issues.push(`${label} report runId "${report.runId}" is duplicated.`);
    } else {
      runIds.add(report.runId);
    }
    if (!report.source?.gitCommit || report.source.gitCommit !== first.source?.gitCommit) {
      issues.push(`${label} reports must come from the same source commit.`);
    }

    const results = index === 0 ? firstResults : indexResults(report, issues, label);
    for (const key of firstResults.keys()) {
      const result = results.get(key);
      if (!result) {
        issues.push(`${label} report ${index + 1} is missing result "${key}".`);
        continue;
      }
      const samples = timingSamples(result);
      if (samples.length < MINIMUM_TIMING_SAMPLES) {
        issues.push(
          `${label} report ${index + 1} result "${key}" needs at least ${MINIMUM_TIMING_SAMPLES} finite raw timing samples.`,
        );
        continue;
      }
      pooledSamples.get(key).push(...samples);
    }
    for (const key of results.keys()) {
      if (!firstResults.has(key)) issues.push(`${label} report ${index + 1} has unexpected result "${key}".`);
    }
  }

  if (issues.length > 0) return { issues };
  return {
    issues,
    report: {
      ...first,
      results: [...firstResults].map(([key, result]) => ({ ...result, samplesMs: pooledSamples.get(key) })),
    },
  };
}

function reportPaths(paths) {
  const values = Array.isArray(paths) ? paths : [paths];
  return values.flatMap((value) =>
    String(value)
      .split(',')
      .map((path) => path.trim())
      .filter(Boolean),
  );
}

async function readReportGroup(paths) {
  return Promise.all(paths.map(async (path) => JSON.parse(await readFile(path, 'utf8'))));
}

function resultKey(report, result) {
  const workload = result.workload ?? report.workload;
  const workloadName = typeof workload === 'string' ? workload : (workload?.variant ?? stableJson(workload));
  const name =
    result.framework ?? result.name ?? result.strategy ?? (report.results.length === 1 ? report.suite : null);
  if (!name) throw new Error('Each benchmark result must have a framework, name, or strategy field.');
  return `${workloadName} / ${name}`;
}

function timingSamples(result) {
  const samples = result.samplesMs ?? result.samples ?? result.compilerMs?.samples;
  if (!Array.isArray(samples) || samples.some((sample) => !Number.isFinite(sample) || sample < 0)) return [];
  return samples;
}

function percentile(sortedSamples, fraction) {
  const index = Math.min(sortedSamples.length - 1, Math.ceil(fraction * sortedSamples.length) - 1);
  return sortedSamples[index] ?? 0;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [baselinePath, candidatePath] = process.argv.slice(2);
  if (!baselinePath || !candidatePath) {
    throw new Error(
      'Usage: node scripts/compare-reports.mjs <baseline.json[,baseline-2.json,...]> <candidate.json[,candidate-2.json,...]>',
    );
  }
  const result = await compareBenchmarkReportFiles(baselinePath, candidatePath);
  for (const issue of result.issues) console.error(`Cannot compare: ${issue}`);
  for (const comparison of result.comparisons) {
    console.log(
      `${comparison.passed ? 'PASS' : 'FAIL'} ${comparison.key}: baseline p95 ${comparison.baselineP95Ms.toFixed(3)} ms; ` +
        `candidate p95 ${comparison.candidateP95Ms.toFixed(3)} ms; allowed ${comparison.allowedP95Ms.toFixed(3)} ms ` +
        `(baseline MAD ${comparison.baselineMadMs.toFixed(3)} ms; ${comparison.baselineSampleCount} baseline and ` +
        `${comparison.candidateSampleCount} candidate samples).`,
    );
  }
  if (!result.compatible || result.comparisons.some((comparison) => !comparison.passed)) process.exitCode = 1;
}
