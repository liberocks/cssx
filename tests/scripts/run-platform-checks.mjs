import { spawn } from 'node:child_process';
import { copyFile, mkdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import process from 'node:process';

const root = resolve(import.meta.dirname, '../..');
const frameworks = ['astro', 'gatsby', 'next', 'react', 'vite', 'remix', 'solid', 'effect-ui'];
const packageManagers = ['npm', 'pnpm', 'yarn', 'bun'];
const platform = process.platform;

function executable(name) {
  if (platform !== 'win32') return name;
  if (name === 'pnpm' || name === 'corepack') return `${name}.cmd`;
  if (name === 'cargo' || name === 'rustup') return `${name}.exe`;
  return name;
}

function run(name, args, { cwd = root, env = process.env } = {}) {
  const command = executable(name);
  console.log(`\n> ${name} ${args.join(' ')}`);

  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      shell: platform === 'win32' && command.endsWith('.cmd'),
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolveRun();
        return;
      }
      reject(new Error(`${name} ${args.join(' ')} failed with ${signal ?? `code ${code ?? 'unknown'}`}.`));
    });
  });
}

const pnpm = (args, options) => run('pnpm', args, options);
const runNodeScript = (script, args = [], options = {}) => run(process.execPath, [script, ...args], options);

async function runRustChecks() {
  await run('rustup', ['toolchain', 'install', '1.101.0', '--profile', 'minimal', '--component', 'clippy,rustfmt']);
  await run('cargo', [
    '+1.101.0',
    'fmt',
    '--manifest-path',
    'packages/compiler/native/Cargo.toml',
    '--all',
    '--',
    '--check',
  ]);
  await run('cargo', [
    '+1.101.0',
    'test',
    '--locked',
    '--manifest-path',
    'packages/compiler/native/Cargo.toml',
    '--workspace',
    '--jobs',
    '2',
  ]);
  await run('cargo', [
    '+1.101.0',
    'clippy',
    '--locked',
    '--manifest-path',
    'packages/compiler/native/Cargo.toml',
    '--workspace',
    '--all-targets',
    '--jobs',
    '2',
    '--',
    '-D',
    'warnings',
  ]);
}

async function runNativeFormatterChecks() {
  await run('cargo', [
    '+1.101.0',
    'build',
    '--locked',
    '--manifest-path',
    'packages/compiler/native/Cargo.toml',
    '--release',
    '--jobs',
    '2',
    '-p',
    'cssx-compiler-node',
  ]);

  const nativeArtifacts = {
    linux: ['packages/compiler/native/target/release/libcssx_compiler_node.so', 'cssx_compiler_node.linux-x64.node'],
    darwin: [
      'packages/compiler/native/target/release/libcssx_compiler_node.dylib',
      'cssx_compiler_node.darwin-arm64.node',
    ],
    win32: ['packages/compiler/native/target/release/cssx_compiler_node.dll', 'cssx_compiler_node.win32-x64.node'],
  };
  const [source, destination] = nativeArtifacts[platform];
  const nativePackageDirectory = join(root, 'packages/compiler-native/native');
  await mkdir(nativePackageDirectory, { recursive: true });
  await copyFile(join(root, source), join(nativePackageDirectory, destination));

  await pnpm(['exec', 'vitest', 'run', '--maxWorkers=1', 'packages/formatter/tests'], {
    env: { ...process.env, CSSX_TEST_NATIVE_COMPILER: '1' },
  });
}

async function runPackageManagerChecks() {
  for (const manager of packageManagers) {
    if (manager === 'yarn') await run('corepack', ['enable']);
    await runNodeScript('tests/scripts/packed-consumer.mjs', [manager]);
  }
}

async function runFrameworkChecks() {
  if (platform !== 'linux') await pnpm(['--dir', 'tests', 'exec', 'playwright', 'install', 'chromium']);

  for (const framework of frameworks) {
    const example = framework === 'effect-ui-ssr' ? 'effect-ui' : framework === 'hybrid' ? 'vite' : framework;
    const alreadyInstalled =
      (platform === 'linux' && ['astro', 'vite'].includes(framework)) ||
      framework === 'effect-ui-ssr' ||
      framework === 'hybrid';
    if (!alreadyInstalled) await pnpm(['--dir', `examples/${example}`, 'install', '--no-frozen-lockfile']);

    const modes = ['hybrid', 'effect-ui-ssr'].includes(framework) ? ['production'] : ['development', 'production'];
    for (const mode of modes) {
      const env = { ...process.env, CSSX_VISUAL_SCREENSHOTS: '0' };
      if (mode === 'development') {
        env.CSSX_ENFORCE_HMR_BUDGET = platform === 'linux' ? 'true' : 'false';
        if (framework === 'next' && platform === 'win32') env.CSSX_NEXT_BUNDLER = 'webpack';
      }

      await runNodeScript('tests/scripts/run-framework-test.mjs', [framework, mode], { env });
    }
  }
}

async function runElectronChecks() {
  const electronDirectory = join(root, 'examples/electron');
  await pnpm(['--dir', 'examples/electron', 'install', '--frozen-lockfile']);

  if (platform === 'linux') {
    await pnpm(['--dir', 'examples/electron', 'exec', 'electron', '--version'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    });
    const sandbox = await realpath(join(electronDirectory, 'node_modules/electron/dist/chrome-sandbox'));
    await run('sudo', ['chown', 'root:root', sandbox]);
    await run('sudo', ['chmod', '4755', sandbox]);
    await run('xvfb-run', ['--auto-servernum', 'pnpm', 'test'], { cwd: electronDirectory });
    return;
  }

  await pnpm(['test'], { cwd: electronDirectory });
}

async function runReactNativeChecks() {
  await pnpm(['--dir', 'examples/react-native', 'install', '--frozen-lockfile']);
  await pnpm(['test'], { cwd: join(root, 'examples/react-native') });
}

async function runUbuntuOnlyChecks() {
  if (platform !== 'linux') return;

  await pnpm(['format:check']);
  await pnpm(['lint']);
  await pnpm(['test:coverage']);
  await pnpm(['build:packages']);
  await pnpm(['--dir', 'packages/docs', 'build']);

  await pnpm(['--dir', 'examples/astro', 'install', '--frozen-lockfile']);
  await pnpm(['test:release'], {
    env: { ...process.env, CSSX_DISABLE_NATIVE_COMPILER: '1' },
  });
  await pnpm(['--dir', 'tests', 'exec', 'playwright', 'install', '--with-deps', 'chromium']);
  await pnpm(['--dir', 'tests', 'test:conformance']);
  await pnpm(['--dir', 'examples/vite', 'install', '--frozen-lockfile']);
  await runNodeScript('tests/scripts/run-framework-test.mjs', ['hybrid', 'production']);
  await pnpm(['benchmark:dev-hmr']);

  await pnpm(['build']);

  await pnpm(['--dir', 'examples/expo', 'install', '--frozen-lockfile']);
  await pnpm(['test'], { cwd: join(root, 'examples/expo') });

  await pnpm(['test:hmr']);
}

async function runUbuntuBenchmarks() {
  if (platform !== 'linux') return;
  await pnpm(['benchmark']);
}

await runRustChecks();
await runPackageManagerChecks();
await runUbuntuOnlyChecks();
await runFrameworkChecks();
await runElectronChecks();
await runReactNativeChecks();
await runNativeFormatterChecks();
await runUbuntuBenchmarks();

console.log(`\nAll sequential platform checks passed on ${platform}.`);
