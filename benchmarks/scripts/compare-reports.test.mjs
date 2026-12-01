import assert from 'node:assert/strict';
import test from 'node:test';

import { compareBenchmarkReportGroups, compareBenchmarkReports } from './compare-reports.mjs';

function report(samples, overrides = {}) {
  return {
    schemaVersion: 1,
    suite: 'development-hmr-cached-project-scan',
    runId: 'test-run',
    source: { gitCommit: 'test-commit', pnpmLockSha256: 'same-lock' },
    environment: {
      platform: 'darwin',
      architecture: 'arm64',
      operatingSystem: '26.1',
      cpuModel: 'Apple M1',
      cpuCount: 8,
      node: 'v22.23.4',
      pnpm: '12.14.0',
    },
    versions: { cssx: '0.15.0', chromium: '156.0.8078.4' },
    parity: { status: 'passed', fixture: 'canonical cards', browser: { name: 'chromium', version: '156.0.8078.4' } },
    workload: { sourceModules: 400, warmEdits: 30 },
    results: [{ name: 'CSSX scan', samplesMs: samples }],
    ...overrides,
  };
}

const baselineSamples = [10, 11, 12, 12, 12, 12, 12, 12, 14, 14, 14, 14, 16, 16, 16, 16, 16, 16, 16, 16];
const lowVarianceSamples = [10, 12, 15, 18, 21, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22, 22];

test('accepts candidate p95 inside three measured baseline MADs', () => {
  const result = compareBenchmarkReports(report(baselineSamples), report(lowVarianceSamples));
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].baselineP95Ms, 16);
  assert.equal(result.comparisons[0].baselineMadMs, 2);
  assert.equal(result.comparisons[0].allowedP95Ms, 22);
  assert.equal(result.comparisons[0].passed, true);
});

test('fails a candidate p95 outside the measured baseline variance envelope', () => {
  const result = compareBenchmarkReports(report(baselineSamples), report([...Array(18).fill(10), 23, 24]));
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].passed, false);
});

test('rejects comparisons across lockfiles or machine profiles', () => {
  const candidate = report(baselineSamples, {
    source: { pnpmLockSha256: 'different-lock' },
    environment: { ...report([]).environment, cpuModel: 'different CPU' },
  });
  const result = compareBenchmarkReports(report(baselineSamples), candidate);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('lockfile hash')));
  assert.ok(result.issues.some((issue) => issue.includes('machine profile')));
});

test('rejects reports without parity, matching workloads, or enough samples', () => {
  const baseline = report(baselineSamples);
  const candidate = report(baselineSamples, {
    parity: { status: 'failed' },
    workload: { sourceModules: 800, warmEdits: 30 },
  });
  const result = compareBenchmarkReports(baseline, candidate);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('same workload')));
  assert.ok(result.issues.some((issue) => issue.includes('parity')));
  const shortSamples = compareBenchmarkReports(
    report(baselineSamples.slice(0, 19)),
    report(baselineSamples.slice(0, 19)),
  );
  assert.ok(shortSamples.issues.some((issue) => issue.includes('20 raw timing samples')));
});

test('rejects reports with missing provenance or duplicate results', () => {
  const missingProfile = report(baselineSamples, {
    environment: { node: 'v22.23.4' },
  });
  const missingProvenance = compareBenchmarkReports(report(baselineSamples), missingProfile);
  assert.equal(missingProvenance.compatible, false);
  assert.ok(missingProvenance.issues.some((issue) => issue.includes('machine profile field')));

  const duplicateResults = report(baselineSamples, {
    results: [{ name: 'CSSX scan', samplesMs: baselineSamples }],
  });
  const duplicate = compareBenchmarkReports(report(baselineSamples), duplicateResults);
  assert.equal(duplicate.compatible, true);
  assert.equal(duplicate.comparisons[0].passed, true);
  const duplicatedBaseline = report(baselineSamples, {
    results: [
      { name: 'CSSX scan', samplesMs: baselineSamples },
      { name: 'CSSX scan', samplesMs: baselineSamples },
    ],
  });
  const duplicateKey = compareBenchmarkReports(duplicatedBaseline, report(baselineSamples));
  assert.equal(duplicateKey.compatible, false);
  assert.ok(duplicateKey.issues.some((issue) => issue.includes('duplicate result')));
});

test('rejects missing or malformed reports without throwing', () => {
  assert.equal(compareBenchmarkReports(null, report(baselineSamples)).compatible, false);
  const malformed = report(baselineSamples, {
    results: [{ name: 'CSSX scan', samplesMs: ['not-a-number'] }],
  });
  const result = compareBenchmarkReports(report(baselineSamples), malformed);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('20 raw timing samples')));
});

test('compares one-row aggregate reports without an explicit result name', () => {
  const baseline = report(baselineSamples, {
    suite: 'development-hmr-cached-project-scan',
    results: [{ workload: report([]).workload, samplesMs: baselineSamples }],
  });
  const candidate = report(lowVarianceSamples, {
    suite: 'development-hmr-cached-project-scan',
    results: [{ workload: report([]).workload, samplesMs: lowVarianceSamples }],
  });
  const result = compareBenchmarkReports(baseline, candidate);
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].key.endsWith('/ development-hmr-cached-project-scan'), true);
});

test('pools repeated reports only when each group has one commit and unique run IDs', () => {
  const before = [
    report(baselineSamples, { runId: 'before-1', source: { gitCommit: 'before-sha', pnpmLockSha256: 'same-lock' } }),
    report(baselineSamples, { runId: 'before-2', source: { gitCommit: 'before-sha', pnpmLockSha256: 'same-lock' } }),
  ];
  const after = [
    report(lowVarianceSamples, { runId: 'after-1', source: { gitCommit: 'after-sha', pnpmLockSha256: 'same-lock' } }),
    report(lowVarianceSamples, { runId: 'after-2', source: { gitCommit: 'after-sha', pnpmLockSha256: 'same-lock' } }),
  ];
  const result = compareBenchmarkReportGroups(before, after);
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].baselineSampleCount, 40);
  assert.equal(result.comparisons[0].candidateSampleCount, 40);
  assert.equal(result.comparisons[0].passed, true);

  const mixedCommit = compareBenchmarkReportGroups(
    [before[0], { ...before[1], source: { ...before[1].source, gitCommit: 'unexpected-sha' } }],
    after,
  );
  assert.equal(mixedCommit.compatible, false);
  assert.ok(mixedCommit.issues.some((issue) => issue.includes('same source commit')));

  const duplicateRun = compareBenchmarkReportGroups([before[0], before[0]], after);
  assert.equal(duplicateRun.compatible, false);
  assert.ok(duplicateRun.issues.some((issue) => issue.includes('runId') && issue.includes('duplicated')));
});
