import assert from 'node:assert/strict';
import test from 'node:test';

import { compareBenchmarkReports } from './compare-reports.mjs';

function report(samples, overrides = {}) {
  return {
    schemaVersion: 1,
    suite: 'development-hmr-cached-project-scan',
    source: { pnpmLockSha256: 'same-lock' },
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

test('accepts candidate p95 inside three measured baseline MADs', () => {
  const result = compareBenchmarkReports(report([10, 11, 12, 13, 14, 15, 16]), report([10, 12, 15, 18, 21, 22, 22]));
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].baselineP95Ms, 16);
  assert.equal(result.comparisons[0].baselineMadMs, 2);
  assert.equal(result.comparisons[0].allowedP95Ms, 22);
  assert.equal(result.comparisons[0].passed, true);
});

test('fails a candidate p95 outside the measured baseline variance envelope', () => {
  const result = compareBenchmarkReports(report([10, 11, 12, 13, 14, 15, 16]), report([10, 11, 12, 13, 14, 15, 23]));
  assert.equal(result.compatible, true);
  assert.equal(result.comparisons[0].passed, false);
});

test('rejects comparisons across lockfiles or machine profiles', () => {
  const candidate = report([10, 11, 12, 13, 14, 15, 16], {
    source: { pnpmLockSha256: 'different-lock' },
    environment: { ...report([]).environment, cpuModel: 'different CPU' },
  });
  const result = compareBenchmarkReports(report([10, 11, 12, 13, 14, 15, 16]), candidate);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('lockfile hash')));
  assert.ok(result.issues.some((issue) => issue.includes('machine profile')));
});

test('rejects reports without parity, matching workloads, or enough samples', () => {
  const baseline = report([10, 11, 12, 13, 14]);
  const candidate = report([10, 11, 12, 13, 14], {
    parity: { status: 'failed' },
    workload: { sourceModules: 800, warmEdits: 30 },
  });
  const result = compareBenchmarkReports(baseline, candidate);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('same workload')));
  assert.ok(result.issues.some((issue) => issue.includes('parity')));
  const shortSamples = compareBenchmarkReports(report([10, 11, 12, 13]), report([10, 11, 12, 13]));
  assert.ok(shortSamples.issues.some((issue) => issue.includes('five raw timing samples')));
});

test('rejects reports with missing provenance or duplicate results', () => {
  const missingProfile = report([10, 11, 12, 13, 14], {
    environment: { node: 'v22.23.4' },
  });
  const missingProvenance = compareBenchmarkReports(report([10, 11, 12, 13, 14]), missingProfile);
  assert.equal(missingProvenance.compatible, false);
  assert.ok(missingProvenance.issues.some((issue) => issue.includes('machine profile field')));

  const duplicateResults = report([10, 11, 12, 13, 14], {
    results: [{ name: 'CSSX scan', samplesMs: [10, 11, 12, 13, 14] }],
  });
  const duplicate = compareBenchmarkReports(report([10, 11, 12, 13, 14]), duplicateResults);
  assert.equal(duplicate.compatible, true);
  assert.equal(duplicate.comparisons[0].passed, true);
  const duplicatedBaseline = report([10, 11, 12, 13, 14], {
    results: [
      { name: 'CSSX scan', samplesMs: [10, 11, 12, 13, 14] },
      { name: 'CSSX scan', samplesMs: [10, 11, 12, 13, 14] },
    ],
  });
  const duplicateKey = compareBenchmarkReports(duplicatedBaseline, report([10, 11, 12, 13, 14]));
  assert.equal(duplicateKey.compatible, false);
  assert.ok(duplicateKey.issues.some((issue) => issue.includes('duplicate result')));
});

test('rejects missing or malformed reports without throwing', () => {
  assert.equal(compareBenchmarkReports(null, report([10, 11, 12, 13, 14])).compatible, false);
  const malformed = report([10, 11, 12, 13, 14], {
    results: [{ name: 'CSSX scan', samplesMs: ['not-a-number'] }],
  });
  const result = compareBenchmarkReports(report([10, 11, 12, 13, 14]), malformed);
  assert.equal(result.compatible, false);
  assert.ok(result.issues.some((issue) => issue.includes('five raw timing samples')));
});
