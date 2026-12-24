import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import { frameworkDefinition } from '../shared/frameworks.js';

const [framework, mode] = process.argv.slice(2);
const definition = frameworkDefinition(framework, mode);
const root = resolve(import.meta.dirname, '../..');
const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

/** Runs one process and resolves when it exits successfully. */
function run(args, cwd, env = {}) {
  const executable = framework === 'next' ? process.execPath : command;
  const projectArgs = framework === 'next' ? [resolve(cwd, 'node_modules/next/dist/bin/next'), ...args.slice(2)] : args;
  return new Promise((resolveRun, reject) => {
    const child = spawn(executable, projectArgs, {
      cwd,
      env: { ...process.env, ...env },
      shell: framework !== 'next' && process.platform === 'win32',
      stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolveRun();
        return;
      }
      reject(new Error(`${framework} ${mode} exited with ${signal ?? `code ${code ?? 'unknown'}`}.`));
    });
  });
}

/** Starts the persistent framework server and forwards lifecycle signals. */
function serve(args, cwd, env = {}) {
  const output = [];
  const executable = framework === 'next' ? process.execPath : command;
  const projectArgs = framework === 'next' ? [resolve(cwd, 'node_modules/next/dist/bin/next'), ...args.slice(2)] : args;
  const child = spawn(executable, projectArgs, {
    cwd,
    env: { ...process.env, ...env },
    shell: framework !== 'next' && process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk) => {
      output.push(chunk);
      process.stdout.write(chunk);
    });
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => child.kill(signal));
  }
  child.once('error', (error) => {
    throw error;
  });
  // `close` waits for stdout and stderr to flush; `exit` can happen first and
  // otherwise hides the framework's startup failure from the CI log.
  child.once('close', (code, signal) => {
    if (code !== 0) {
      const logs = resolve(root, 'tests/test-results', `${framework}-${mode}-server.log`);
      mkdirSync(resolve(root, 'tests/test-results'), { recursive: true });
      writeFileSync(logs, Buffer.concat(output));
      console.error(`${framework} ${mode} server exited with ${signal ?? `code ${code ?? 'unknown'}`}.`);
      if (output.length === 0) console.error('The framework process produced no startup output.');
    }
    process.exit(code ?? 1);
  });
}

const example = resolve(root, 'examples', framework);
const local = (binary, ...args) => ['exec', binary, ...args];
const host = ['--host', '127.0.0.1', '--port', String(definition.port)];
const nextBundlerFlag = process.env.CSSX_NEXT_BUNDLER === 'webpack' ? '--webpack' : '--turbopack';

if (mode === 'development') {
  switch (framework) {
    case 'astro':
      serve(local('astro', 'dev', ...host), example, { ASTRO_DEV_BACKGROUND: '0' });
      break;
    case 'gatsby':
      serve(local('gatsby', 'develop', '--host', '127.0.0.1', '--port', String(definition.port)), example);
      break;
    case 'next':
      await rm(resolve(example, '.next'), { recursive: true, force: true });
      serve(
        local('next', 'dev', nextBundlerFlag, '--hostname', '127.0.0.1', '--port', String(definition.port)),
        example,
      );
      break;
    case 'react':
      serve(['run', 'dev'], example, {
        BROWSER: 'none',
        HOST: '127.0.0.1',
        PORT: String(definition.port),
      });
      break;
    case 'vite':
    case 'solid':
    case 'effect-ui':
      serve(local('vite', ...host), example);
      break;
    case 'effect-ui-ssr':
      throw new Error('The Effect UI SSR deployment fixture is production-only.');
    case 'hybrid':
      throw new Error('The hybrid rendering fixture is production-only.');
    case 'remix':
      serve(local('react-router', 'dev', '--host', '127.0.0.1', '--port', String(definition.port)), example);
      break;
    default:
      throw new Error(`Unsupported development framework: ${framework}`);
  }
} else {
  const build = async () => {
    switch (framework) {
      case 'astro':
        await run(local('astro', 'build'), example);
        serve(local('astro', 'preview', ...host), example, { ASTRO_PREVIEW_BACKGROUND: '0' });
        break;
      case 'gatsby':
        await run(local('gatsby', 'clean'), example);
        await run(local('gatsby', 'build'), example);
        serve(local('gatsby', 'serve', '-H', '127.0.0.1', '-p', String(definition.port)), example);
        break;
      case 'next':
        await rm(resolve(example, '.next'), { recursive: true, force: true });
        await run(local('next', 'build', nextBundlerFlag), example);
        serve(local('next', 'start', '--hostname', '127.0.0.1', '--port', String(definition.port)), example);
        break;
      case 'react':
        await run(['run', 'build'], example);
        serve(
          ['exec', 'node', resolve(root, 'tests/scripts/static-server.mjs'), 'build', String(definition.port)],
          example,
        );
        break;
      case 'vite':
      case 'solid':
      case 'effect-ui':
        await run(local('vite', 'build'), example);
        serve(local('vite', 'preview', ...host), example);
        break;
      case 'effect-ui-ssr':
        await run(local('run', 'build:ssr'), example);
        serve(local('run', 'serve:ssr'), example, {
          CSSX_EFFECT_UI_SSR_PORT: String(definition.port),
          CSSX_EFFECT_UI_STATIC_PORT: '4322',
        });
        break;
      case 'hybrid':
        await run(['run', 'build:hybrid'], resolve(root, 'examples/vite'));
        serve(['run', 'serve:hybrid'], resolve(root, 'examples/vite'));
        break;
      case 'remix':
        await run(local('react-router', 'build'), example);
        serve(local('react-router-serve', './build/server/index.js'), example, { PORT: String(definition.port) });
        break;
      default:
        throw new Error(`Unsupported production framework: ${framework}`);
    }
  };
  void build().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
