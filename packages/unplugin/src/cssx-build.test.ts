import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';

import { getBuildId, runCssxBuild, saveBuildId, startCssxBuildIfInvoked } from './cssx-build';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

it('shares one build identifier between separately invoked discovery and emission jobs', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-test-'));
  temporaryDirectories.push(session);
  const logPath = join(session, 'phases.txt');
  const childScript = `require('node:fs').appendFileSync(${JSON.stringify(logPath)}, process.env.CSSX_CLASS_NAME_PHASE + ':' + process.env.CSSX_BUILD_ID + '\\n')`;

  expect(await runCssxBuild(['discover', '--session', session, '--', process.execPath, '-e', childScript])).toBe(0);
  expect(await runCssxBuild(['seal', '--session', session])).toBe(0);
  expect(await runCssxBuild(['emit', '--session', session, '--', process.execPath, '-e', childScript])).toBe(0);

  const phases = (await readFile(logPath, 'utf8')).trim().split('\n');
  expect(phases).toHaveLength(2);
  expect(phases[0]).toMatch(/^discover:[A-Za-z0-9_-]+$/);
  expect(phases[1]).toBe(`emit:${phases[0]!.split(':')[1]}`);
});

it('runs the wrapped command twice for a single production build', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-build-run-test-'));
  temporaryDirectories.push(directory);
  const logPath = join(directory, 'phases.txt');
  const childScript = `require('node:fs').appendFileSync(${JSON.stringify(logPath)}, process.env.CSSX_CLASS_NAME_PHASE + '\\n')`;

  expect(await runCssxBuild(['run', '--', process.execPath, '-e', childScript])).toBe(0);
  expect((await readFile(logPath, 'utf8')).trim().split('\n')).toEqual(['discover', 'emit']);
});

it('keeps the sealed map available until the emitted build command exits', async () => {
  const childScript = `if (process.env.CSSX_CLASS_NAME_PHASE === 'emit') {
  setTimeout(() => {
    try {
      const manifest = JSON.parse(require('node:fs').readFileSync(process.env.CSSX_CLASS_NAME_MAP, 'utf8'));
      process.exit(manifest.sealed ? 0 : 2);
    } catch {
      process.exit(3);
    }
  }, 50);
}`;

  expect(await runCssxBuild(['run', '--', process.execPath, '-e', childScript])).toBe(0);
});

it.each(['discover', 'emit'] as const)(
  'reuses the active compact class-name session for nested runs during %s',
  async (phase) => {
    const directory = await mkdtemp(join(tmpdir(), 'cssx-build-nested-run-test-'));
    temporaryDirectories.push(directory);
    const logPath = join(directory, 'phases.jsonl');
    const manifestPath = join(directory, 'active-classnames.json');
    vi.stubEnv('CSSX_BUILD_ID', 'outer-build');
    vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
    vi.stubEnv('CSSX_CLASS_NAME_PHASE', phase);
    const childScript = `require('node:fs').appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ phase: process.env.CSSX_CLASS_NAME_PHASE, map: process.env.CSSX_CLASS_NAME_MAP, buildId: process.env.CSSX_BUILD_ID }) + '\\n')`;

    expect(await runCssxBuild(['run', '--', process.execPath, '-e', childScript])).toBe(0);

    const runs = (await readFile(logPath, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(runs).toEqual([{ phase, map: manifestPath, buildId: 'outer-build' }]);
    await expect(readFile(join(directory, 'build-id'), 'utf8')).rejects.toThrow();
  },
);

it('keeps an explicitly selected session independent from the active session', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-build-explicit-nested-session-test-'));
  temporaryDirectories.push(directory);
  const session = join(directory, 'explicit-session');
  const logPath = join(directory, 'phases.jsonl');
  vi.stubEnv('CSSX_BUILD_ID', 'outer-build');
  vi.stubEnv('CSSX_CLASS_NAME_MAP', join(directory, 'active-classnames.json'));
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const childScript = `require('node:fs').appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ phase: process.env.CSSX_CLASS_NAME_PHASE, map: process.env.CSSX_CLASS_NAME_MAP }) + '\\n')`;

  expect(await runCssxBuild(['run', '--session', session, '--', process.execPath, '-e', childScript])).toBe(0);

  const runs = (await readFile(logPath, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(runs).toEqual([
    { phase: 'discover', map: join(session, 'classnames.json') },
    { phase: 'emit', map: join(session, 'classnames.json') },
  ]);
  expect(JSON.parse(await readFile(join(session, 'classnames.json'), 'utf8')).sealed).toBe(true);
});

it('starts a new session when no compact class-name phase is active', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-build-inactive-nested-session-test-'));
  temporaryDirectories.push(directory);
  const logPath = join(directory, 'phases.jsonl');
  vi.stubEnv('CSSX_BUILD_ID', 'outer-build');
  vi.stubEnv('CSSX_CLASS_NAME_MAP', join(directory, 'inactive-classnames.json'));
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'idle');
  const childScript = `require('node:fs').appendFileSync(${JSON.stringify(logPath)}, JSON.stringify({ phase: process.env.CSSX_CLASS_NAME_PHASE, map: process.env.CSSX_CLASS_NAME_MAP }) + '\\n')`;

  expect(await runCssxBuild(['run', '--', process.execPath, '-e', childScript])).toBe(0);

  const runs = (await readFile(logPath, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  expect(runs).toHaveLength(2);
  expect(runs.map((run) => run.phase)).toEqual(['discover', 'emit']);
  expect(runs.every((run) => run.map !== process.env.CSSX_CLASS_NAME_MAP)).toBe(true);
});

it('returns a discovery command failure without sealing or emitting', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-failure-test-'));
  temporaryDirectories.push(session);

  expect(await runCssxBuild(['discover', '--session', session, '--', process.execPath, '-e', 'process.exit(3)'])).toBe(
    3,
  );
  await expect(readFile(join(session, 'classnames.json'), 'utf8')).rejects.toThrow();
});

it('checks arguments and reports when a session changes its build ID', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-id-test-'));
  temporaryDirectories.push(session);
  vi.stubEnv('CSSX_BUILD_ID', 'first-build');

  await expect(runCssxBuild(['discover', '--session', session, '--', process.execPath, '-e', ''])).resolves.toBe(0);
  vi.stubEnv('CSSX_BUILD_ID', 'second-build');
  await expect(runCssxBuild(['emit', '--session', session, '--', process.execPath, '-e', ''])).rejects.toThrow(
    'must match the ID already recorded',
  );
  await expect(runCssxBuild([])).rejects.toThrow('Usage: cssx-build');
  await expect(runCssxBuild(['run', '--session'])).rejects.toThrow('requires -- <command>');
  await expect(runCssxBuild(['discover', '--', process.execPath, '-e', ''])).rejects.toThrow('--session');
  await expect(runCssxBuild(['seal'])).rejects.toThrow('--session');
  await expect(runCssxBuild(['seal', '--session', session, '--'])).rejects.toThrow('does not accept a command');
  await expect(runCssxBuild(['discover', '--session', session])).rejects.toThrow('requires -- <command>');
  await expect(runCssxBuild(['run', '--unexpected'])).rejects.toThrow('Unexpected cssx-build argument');
});

it('waits for a concurrently written build ID in the split session directory', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-empty-id-'));
  temporaryDirectories.push(session);
  await mkdir(session, { recursive: true });
  const buildIdPath = join(session, 'build-id');
  await writeFile(buildIdPath, '');
  setTimeout(() => {
    void writeFile(buildIdPath, 'restored-build-id\n');
  }, 1);

  expect(await runCssxBuild(['discover', '--session', session, '--', process.execPath, '-e', ''])).toBe(0);
  expect((await readFile(buildIdPath, 'utf8')).trim()).toBe('restored-build-id');
});

it('rejects a build ID that remains empty after waiting for another process', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-stuck-id-'));
  temporaryDirectories.push(session);
  const buildIdPath = join(session, 'build-id');
  await writeFile(buildIdPath, '');
  vi.stubEnv('CSSX_BUILD_ID', '');
  const immediateTimeout = ((callback: unknown) => {
    if (typeof callback === 'function') {
      callback();
    }
    return {} as ReturnType<typeof setTimeout>;
  }) as typeof setTimeout;
  const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(immediateTimeout);

  try {
    await expect(getBuildId(session)).rejects.toThrow(
      `CSSX compact class-name session has an empty build ID: ${buildIdPath}`,
    );
    expect(setTimeoutSpy).toHaveBeenCalledTimes(250);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 20);
  } finally {
    setTimeoutSpy.mockRestore();
  }
});

it('keeps one ID when discovery jobs race and rejects a conflicting configured ID', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-race-test-'));
  temporaryDirectories.push(session);
  const results = await Promise.allSettled([getBuildId(session, 'first-build'), getBuildId(session, 'second-build')]);

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
  await expect(getBuildId(session, (await readFile(join(session, 'build-id'), 'utf8')).trim())).resolves.toBe(
    (await readFile(join(session, 'build-id'), 'utf8')).trim(),
  );
});

it('tolerates a competing build ID writer and propagates other write failures', async () => {
  const session = await mkdtemp(join(tmpdir(), 'cssx-build-save-id-test-'));
  temporaryDirectories.push(session);
  const buildIdPath = join(session, 'build-id');
  const competingWrite = vi.fn(async () => {
    await writeFile(buildIdPath, 'winner-build\n');
    throw Object.assign(new Error('already exists'), { code: 'EEXIST' });
  });
  await expect(saveBuildId(buildIdPath, 'loser-build', competingWrite as never)).resolves.toBeUndefined();
  expect((await readFile(buildIdPath, 'utf8')).trim()).toBe('winner-build');

  const failedWrite = vi.fn().mockRejectedValue(Object.assign(new Error('disk full'), { code: 'ENOSPC' }));
  await expect(saveBuildId(buildIdPath, 'another-build', failedWrite as never)).rejects.toThrow('disk full');
});

it('reports a missing or signaled build command', async () => {
  await expect(runCssxBuild(['run', '--', 'cssx-build-missing-command'])).rejects.toThrow();
  await expect(
    runCssxBuild(['run', '--', process.execPath, '-e', "process.kill(process.pid, 'SIGTERM')"]),
  ).rejects.toThrow('terminated by SIGTERM');
});

it('starts only for its matching process script and converts CLI errors to exit codes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-build-launch-test-'));
  temporaryDirectories.push(directory);
  const session = join(directory, 'session');
  const moduleUrl = pathToFileURL(join(directory, 'cssx-build.js')).href;
  const exitCodes: number[] = [];
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await startCssxBuildIfInvoked(moduleUrl, undefined, ['seal'], (code) => exitCodes.push(code));
  await startCssxBuildIfInvoked(moduleUrl, join(directory, 'other.js'), ['seal'], (code) => exitCodes.push(code));
  expect(exitCodes).toEqual([]);
  await startCssxBuildIfInvoked(moduleUrl, fileURLToPath(moduleUrl), ['seal', '--session', session], (code) => {
    exitCodes.push(code);
  });
  expect(exitCodes).toEqual([0]);
  process.exitCode = undefined;
  await startCssxBuildIfInvoked(moduleUrl, fileURLToPath(moduleUrl), ['seal', '--session', session]);
  expect(process.exitCode).toBe(0);
  await startCssxBuildIfInvoked(moduleUrl, fileURLToPath(moduleUrl), [], (code) => exitCodes.push(code));
  expect(exitCodes).toEqual([0, 1]);
  expect(consoleError).toHaveBeenCalledOnce();
  await startCssxBuildIfInvoked(
    moduleUrl,
    fileURLToPath(moduleUrl),
    [],
    (code) => exitCodes.push(code),
    async () => {
      throw 'non-error failure';
    },
  );
  expect(consoleError).toHaveBeenCalledWith('non-error failure');
  expect(exitCodes).toEqual([0, 1, 1]);
});

it('runs the built module entry point when it matches the process script', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-build-module-entry-test-'));
  temporaryDirectories.push(directory);
  const manifestPath = join(directory, 'classnames.json');
  const modulePath = fileURLToPath(new URL('./cssx-build.ts', import.meta.url));
  const originalArgv = process.argv;
  const originalExitCode = process.exitCode;
  const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

  try {
    process.argv = [process.execPath, modulePath, 'seal', '--session', directory];
    vi.resetModules();
    await import('./cssx-build');
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        await readFile(manifestPath, 'utf8');
        break;
      } catch {
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 2));
      }
    }
    expect(JSON.parse(await readFile(manifestPath, 'utf8')).sealed).toBe(true);
    expect(process.exitCode).toBe(0);
    expect(consoleInfo).toHaveBeenCalledWith('CSSX sealed 0 generated class names.');
  } finally {
    process.argv = originalArgv;
    process.exitCode = originalExitCode;
  }
});
