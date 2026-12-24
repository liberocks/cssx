#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sealCompactClassNameManifest } from './transforms/compact-class-names';

/** Supported lifecycle steps for one compact class-name build session. */
type BuildAction = 'run' | 'discover' | 'seal' | 'emit';

/** Seal has no child command. Every other action has a command and its arguments. */
type ParsedArguments =
  | { readonly action: 'seal'; readonly session?: string; readonly commandArguments: readonly [] }
  | {
      readonly action: 'run' | 'discover' | 'emit';
      readonly session?: string;
      readonly command: string;
      readonly commandArguments: readonly string[];
    };

/** Runs a build with one configured-length class map shared by discovery and final output. */
export async function runCssxBuild(arguments_: readonly string[]): Promise<number> {
  const parsed = parseArguments(arguments_);
  if (parsed.action === 'seal') {
    if (!parsed.session) {
      throw new Error('cssx-build seal requires --session <directory>.');
    }
    const count = await sealCompactClassNameManifest(join(resolve(parsed.session), 'classnames.json'));
    console.info(`CSSX sealed ${count} generated class names.`);
    return 0;
  }

  if (parsed.action !== 'run' && !parsed.session) {
    throw new Error(`cssx-build ${parsed.action} requires --session <directory>.`);
  }

  const activePhase = process.env.CSSX_CLASS_NAME_PHASE;
  if (
    parsed.action === 'run' &&
    !parsed.session &&
    process.env.CSSX_CLASS_NAME_MAP &&
    (activePhase === 'discover' || activePhase === 'emit')
  ) {
    return runBuildCommand(parsed.command, parsed.commandArguments, process.env);
  }

  const ownedSession = parsed.action === 'run' && !parsed.session;
  const session = parsed.session ? resolve(parsed.session) : await mkdtemp(join(tmpdir(), 'cssx-build-'));
  try {
    const manifestPath = join(session, 'classnames.json');
    const buildId = await getBuildId(session, process.env.CSSX_BUILD_ID);
    const childEnvironment = {
      ...process.env,
      CSSX_BUILD_ID: process.env.CSSX_BUILD_ID ?? buildId,
      CSSX_CLASS_NAME_MAP: manifestPath,
    };
    if (parsed.action === 'run' || parsed.action === 'discover') {
      const discoverExitCode = await runBuildCommand(parsed.command, parsed.commandArguments, {
        ...childEnvironment,
        CSSX_CLASS_NAME_PHASE: 'discover',
      });
      if (discoverExitCode !== 0 || parsed.action === 'discover') {
        return discoverExitCode;
      }
      const count = await sealCompactClassNameManifest(manifestPath);
      console.info(`CSSX sealed ${count} generated class names.`);
    }

    return await runBuildCommand(parsed.command, parsed.commandArguments, {
      ...childEnvironment,
      CSSX_CLASS_NAME_PHASE: 'emit',
    });
  } finally {
    if (ownedSession) {
      await rm(session, { recursive: true, force: true });
    }
  }
}

/** Runs the command-line entry point only when its module is the process script. */
export async function startCssxBuildIfInvoked(
  moduleUrl: string,
  scriptPath: string | undefined,
  arguments_: readonly string[],
  setExitCode: (exitCode: number) => void = (exitCode) => {
    process.exitCode = exitCode;
  },
  runBuild: (arguments_: readonly string[]) => Promise<number> = runCssxBuild,
): Promise<void> {
  if (!scriptPath || resolve(fileURLToPath(moduleUrl)) !== resolve(scriptPath)) {
    return;
  }
  try {
    setExitCode(await runBuild(arguments_));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    setExitCode(1);
  }
}

/** Parses run/discover/seal/emit actions and preserves the wrapped command arguments. */
function parseArguments(arguments_: readonly string[]): ParsedArguments {
  const action = arguments_[0] as BuildAction | undefined;
  if (!action || !['run', 'discover', 'seal', 'emit'].includes(action)) {
    throw new Error('Usage: cssx-build run -- <command> [args...] | discover|seal|emit --session <dir> ...');
  }
  let session: string | undefined;
  let separatorIndex = -1;
  for (let index = 1; index < arguments_.length; index++) {
    if (arguments_[index] === '--') {
      separatorIndex = index;
      break;
    }
    if (arguments_[index] === '--session') {
      session = arguments_[index + 1];
      index++;
    } else {
      throw new Error(`Unexpected cssx-build argument "${arguments_[index]}".`);
    }
  }
  if (action === 'seal') {
    if (separatorIndex !== -1) {
      throw new Error('cssx-build seal does not accept a command.');
    }
    return { action, session, commandArguments: [] };
  }
  if (separatorIndex === -1 || separatorIndex + 1 >= arguments_.length) {
    throw new Error(`cssx-build ${action} requires -- <command> [arguments...].`);
  }
  return {
    action,
    session,
    command: arguments_[separatorIndex + 1]!,
    commandArguments: arguments_.slice(separatorIndex + 2),
  };
}

/** Keeps one build identifier stable when client and server discovery run separately. */
export async function getBuildId(session: string, configuredBuildId?: string): Promise<string> {
  const path = join(session, 'build-id');
  try {
    const existingBuildId = await readSessionBuildId(path);
    if (configuredBuildId && configuredBuildId !== existingBuildId) {
      throw new Error('CSSX_BUILD_ID must match the ID already recorded in this compact class-name session.');
    }
    return existingBuildId;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
  const buildId = configuredBuildId ?? randomBytes(9).toString('base64url');
  await mkdirForSession(path);
  await saveBuildId(path, buildId);
  const savedBuildId = await readSessionBuildId(path);
  if (configuredBuildId && configuredBuildId !== savedBuildId) {
    throw new Error('CSSX_BUILD_ID must match the ID already recorded in this compact class-name session.');
  }
  return savedBuildId;
}

/** Creates a build ID atomically, tolerating another process winning the race. */
export async function saveBuildId(path: string, buildId: string, write: typeof writeFile = writeFile): Promise<void> {
  await write(path, `${buildId}\n`, { flag: 'wx' }).catch(async (error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
      throw error;
    }
  });
}

/** Waits for a concurrently created build ID to finish writing. */
async function readSessionBuildId(path: string): Promise<string> {
  for (let attempt = 0; attempt < 250; attempt++) {
    const value = (await readFile(path, 'utf8')).trim();
    if (value) {
      return value;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error(`CSSX compact class-name session has an empty build ID: ${path}`);
}

/** Creates the session directory before saving its build ID. */
async function mkdirForSession(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
}

/** Starts the requested build command and forwards its exit status. */
function runBuildCommand(command: string, arguments_: readonly string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, arguments_, { stdio: 'inherit', env, shell: process.platform === 'win32' });
    child.once('error', rejectPromise);
    child.once('exit', (code, signal) => {
      if (signal) {
        rejectPromise(new Error(`CSSX build command was terminated by ${signal}.`));
      } else {
        resolvePromise(code!);
      }
    });
  });
}

void startCssxBuildIfInvoked(import.meta.url, process.argv[1], process.argv.slice(2), (exitCode) => {
  process.exitCode = exitCode;
});
