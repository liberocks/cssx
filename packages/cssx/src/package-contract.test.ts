import { access, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { compilerArtifactHashes } from './compiler-artifact-hashes';
import { expectArtifactWithinBudget } from './expect-artifact-within-budget';
import {
  approvedDependencies,
  dependencyFields,
  packageDirectories,
  publicExports,
  workspaceRoot,
} from './package-contract-data';
import type { PackageManifest } from './package-contract-data';
import { readManifest } from './read-manifest';
import { runCommand } from './run-command';
import { runNode } from './run-node';

let fixtureDirectory: string;

beforeAll(async () => {
  fixtureDirectory = await mkdtemp(join(tmpdir(), 'cssx-package-contract-'));
  const scopeDirectory = join(fixtureDirectory, 'node_modules', '@cssxio');
  await mkdir(scopeDirectory, { recursive: true });

  for (const packageDirectory of packageDirectories) {
    const packageName = packageDirectory.split('/').at(-1);
    if (!packageName) {
      throw new Error(`Could not determine package name for ${packageDirectory}.`);
    }
    await symlink(join(workspaceRoot, packageDirectory), join(scopeDirectory, packageName), 'dir');
  }
});

afterAll(async () => {
  await rm(fixtureDirectory, { recursive: true, force: true });
});

describe('published package contract', () => {
  it.each(['esm', 'cjs'] as const)('loads every documented export through native %s resolution', async (format) => {
    const runnerPath = join(fixtureDirectory, `load-${format}.${format === 'esm' ? 'mjs' : 'cjs'}`);
    const entries = JSON.stringify(publicExports.map(({ specifier, exports }) => ({ specifier, exports })));
    const runner =
      format === 'esm'
        ? `const entries = ${entries};\nfor (const { specifier, exports } of entries) {\n  const exportedModule = await import(specifier);\n  for (const name of exports) {\n    if (!(name in exportedModule)) {\n      throw new Error(\`${'${specifier}'} is missing ${'${name}'}\`);\n    }\n  }\n}\n`
        : `const entries = ${entries};\nfor (const { specifier, exports } of entries) {\n  const exportedModule = require(specifier);\n  for (const name of exports) {\n    if (!(name in exportedModule)) {\n      throw new Error(\`${'${specifier}'} is missing ${'${name}'}\`);\n    }\n  }\n}\n`;

    await writeFile(runnerPath, runner);

    const result = await runNode(runnerPath);
    expect(result.stderr).toBe('');
  });

  it('does not load development transports when production adapters are imported', async () => {
    const runnerPath = join(fixtureDirectory, 'production-adapter-import.cjs');
    await writeFile(
      runnerPath,
      `const Module = require('node:module');
let developmentRuntimeLoads = 0;
const load = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === '@cssxio/unplugin/internal/development-runtime') developmentRuntimeLoads++;
  return load.call(this, request, parent, isMain);
};
for (const specifier of [
  '@cssxio/unplugin',
  '@cssxio/unplugin/vite',
  '@cssxio/unplugin/sveltekit',
  '@cssxio/unplugin/rollup',
  '@cssxio/unplugin/webpack',
  '@cssxio/unplugin/rspack',
  '@cssxio/unplugin/esbuild',
  '@cssxio/unplugin/next',
  '@cssxio/unplugin/next-loader',
]) require(specifier);
if (developmentRuntimeLoads !== 0) throw new Error('Production adapter imports loaded the CSSX development runtime.');
`,
    );

    const result = await runNode(runnerPath);
    expect(result.stderr).toBe('');
  });

  it('defers Babel and Vue dependencies until a fallback transform is needed', async () => {
    const runnerPath = join(fixtureDirectory, 'production-fallback-imports.cjs');
    await writeFile(
      runnerPath,
      `const Module = require('node:module');
const loaded = new Set();
const load = Module._load;
Module._load = function(request, parent, isMain) {
  if (['@babel/core', '@cssxio/babel-plugin', '@vue/compiler-sfc'].includes(request)) loaded.add(request);
  return load.call(this, request, parent, isMain);
};
require('@cssxio/unplugin');
if (loaded.size !== 0) throw new Error('The native production adapter eagerly loaded fallback dependencies: ' + [...loaded].join(', '));
`,
    );

    const result = await runNode(runnerPath);
    expect(result.stderr).toBe('');
  });

  it('ships every ESM, CommonJS, and declaration target declared by the public manifests', async () => {
    for (const packageDirectory of packageDirectories) {
      const manifest = await readManifest(packageDirectory);
      const documentedPaths = publicExports
        .filter((entry) => entry.packageDirectory === packageDirectory)
        .map((entry) => entry.exportPath);

      expect(Object.keys(manifest.exports).sort()).toEqual(documentedPaths.sort());
      for (const target of Object.values(manifest.exports)) {
        expect(typeof target.types).toBe('string');
        expect(typeof target.import).toBe('string');
        expect(typeof target.require).toBe('string');
        await Promise.all(
          [target.types, target.import, target.require].map((path) =>
            access(join(workspaceRoot, packageDirectory, path)),
          ),
        );
      }
    }
  });

  it('publishes the formatter CLI and its public API', async () => {
    const manifest = await readManifest('packages/formatter');
    expect(manifest.bin).toEqual({
      cssx: './dist/agent-cli.js',
      'cssx-format': './dist/cli.js',
      'cssx-migrate': './dist/migrate-cli.js',
    });
    for (const binary of Object.values(manifest.bin ?? {})) {
      expect(await readFile(join(workspaceRoot, 'packages/formatter', binary), 'utf8')).toMatch(
        /^#!\/usr\/bin\/env node\n/,
      );
    }
    const formatter = await import('@cssxio/formatter');
    expect(typeof formatter.formatSource).toBe('function');
    expect(typeof formatter.formatUtilityList).toBe('function');
    const migration = await import('@cssxio/formatter/migrate');
    expect(typeof migration.migrateSource).toBe('function');
    const cli = await import('@cssxio/formatter/cli');
    expect(typeof cli.runCssxCli).toBe('function');
    expect(typeof cli.launchCssxCli).toBe('function');
    const schema = JSON.parse(
      await readFile(join(workspaceRoot, 'packages/formatter/schemas/cli-report-v1.schema.json'), 'utf8'),
    ) as { $id: string; oneOf: readonly { $ref: string }[]; $defs: Record<string, unknown> };
    expect(schema.$id).toContain('cli-report-v1.schema.json');
    expect(schema.oneOf.map(({ $ref }) => $ref)).toContain('#/$defs/validateReport');
    expect(schema.$defs.diagnostic).toBeDefined();
  });

  it('publishes the versioned extension schema and checks its declaration API from a consumer', async () => {
    const compiler = await readManifest('packages/compiler');
    expect((compiler as unknown as { files?: readonly string[] }).files).toContain('schemas');
    const schema = JSON.parse(
      await readFile(join(workspaceRoot, 'packages/compiler/schemas/extension-v1.schema.json'), 'utf8'),
    ) as { $id: string; required: readonly string[]; additionalProperties: boolean };
    expect(schema.$id).toContain('extension-v1.schema.json');
    expect(schema.required).toContain('schemaVersion');
    expect(schema.additionalProperties).toBe(false);

    const sourcePath = join(fixtureDirectory, 'cssx-extension-types.mts');
    await writeFile(
      sourcePath,
      `import {
  CSSX_EXTENSION_API_VERSION,
  compileStyleMap,
  defineCssxExtension,
  resolveCssxExtensions,
} from '@cssxio/compiler';
import type { CompilerOptions, CssxExtension } from '@cssxio/compiler';

const extension: CssxExtension = defineCssxExtension({
  schemaVersion: 1,
  name: '@fixture/extension',
  version: '1.0.0',
  cssxApi: '^1.0.0',
  utilities: [{ name: 'fixture-utility', declarations: [{ property: 'display', value: 'grid' }] }],
});
const options: CompilerOptions = { extensions: [extension] };
const resolution = resolveCssxExtensions(options.extensions ?? []);
void compileStyleMap({ panel: 'fixture-utility' }, options);
if (CSSX_EXTENSION_API_VERSION !== '1.0.0' || !resolution.theme.includes('@utility fixture-utility')) {
  throw new Error('The public extension API contract changed.');
}
`,
    );
    await runCommand(
      process.execPath,
      [
        join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        sourcePath,
      ],
      fixtureDirectory,
    );
  });

  it('type-checks keyed styles and props through the published CSSX declaration', async () => {
    const sourcePath = join(fixtureDirectory, 'cssx-types.mts');
    await writeFile(
      sourcePath,
      `import * as cssx from '@cssxio/cssx';
import type {
  SxInput,
  StyleInput,
  StyleMap,
  VariantAxesDefinition,
  VariantRecipeDefinition,
  VariantRecipeOutput,
  VariantRecipeProps,
} from '@cssxio/cssx';

const definitions = { page: 'flex p-6', title: 'text-lg' };
const styles = cssx.create(definitions);
const styleMap: StyleMap<typeof definitions> = styles;
const page: cssx.CompiledStyle = styles.page;
const styleInput: StyleInput = [styles.page, styles.title, false, null];
const props: { readonly className: string } = cssx.props(styleInput);
const sxInput: SxInput = ['flex', false, ['gap-2', null]];
const className: string = cssx.sx(sxInput);
const definition = {
  base: 'inline-flex rounded-md',
  variants: {
    intent: { primary: 'bg-blue-600', outline: 'border bg-transparent' },
    disabled: { true: 'opacity-50', false: null },
  },
  defaultVariants: { intent: 'primary', disabled: false },
  compoundVariants: [{ intent: ['primary', 'outline'], disabled: true, className: 'font-medium' }],
} as const;
const recipeDefinition: VariantRecipeDefinition<typeof definition.variants> = definition;
const axes: VariantAxesDefinition = recipeDefinition.variants;
const button = cssx.variants(recipeDefinition);
const selection: VariantRecipeProps<typeof definition.variants> = { intent: 'outline', disabled: true };
const selectedButton: VariantRecipeOutput = button(selection);
const buttonProps: { readonly className: string } = cssx.props(button({ className: 'app-button' }));
// @ts-expect-error Unknown recipe axes must fail against the published type declarations.
button({ shape: 'pill' });
// @ts-expect-error Unknown axis options must fail against the published type declarations.
button({ intent: 'ghost' });

void page;
void styleMap;
void props;
void className;
void axes;
void selectedButton;
void buttonProps;
`,
    );

    await runCommand(
      process.execPath,
      [
        join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        sourcePath,
      ],
      fixtureDirectory,
    );
  });

  it('type-checks CssxPluginOptions from the unplugin root and adapter entrypoints', async () => {
    const sourcePath = join(fixtureDirectory, 'cssx-plugin-options.mts');
    await writeFile(
      sourcePath,
      `import type { CssxPluginOptions as RootOptions } from '@cssxio/unplugin';
import type { CssxPluginOptions as ViteOptions } from '@cssxio/unplugin/vite';
import type { CssxPluginOptions as SvelteKitOptions } from '@cssxio/unplugin/sveltekit';
import type { CssxPluginOptions as RollupOptions } from '@cssxio/unplugin/rollup';
import type { CssxPluginOptions as WebpackOptions } from '@cssxio/unplugin/webpack';
import type { CssxPluginOptions as RspackOptions } from '@cssxio/unplugin/rspack';
import type { CssxPluginOptions as EsbuildOptions } from '@cssxio/unplugin/esbuild';
import type { CssxPluginOptions as NextOptions } from '@cssxio/unplugin/next';

const cssxOptions = {
  cssFileName: 'static/cssx-deploy.css',
  darkMode: 'class',
  naming: 'hash',
  className: { length: 2 },
  sourceMap: false,
} as const satisfies RootOptions;
const root: RootOptions = cssxOptions;
const vite: ViteOptions = cssxOptions;
const sveltekit: SvelteKitOptions = cssxOptions;
const rollup: RollupOptions = cssxOptions;
const webpack: WebpackOptions = cssxOptions;
const rspack: RspackOptions = cssxOptions;
const esbuild: EsbuildOptions = cssxOptions;
const next: NextOptions = cssxOptions;

void root;
void vite;
void sveltekit;
void rollup;
void webpack;
void rspack;
void esbuild;
void next;
`,
    );

    await runCommand(
      process.execPath,
      [
        join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        sourcePath,
      ],
      fixtureDirectory,
    );
  });

  it('type-checks React Native styles through the published declaration', async () => {
    const sourcePath = join(fixtureDirectory, 'cssx-native-types.mts');
    await writeFile(
      sourcePath,
      `import * as cssx from '@cssxio/react-native';

const styles = cssx.create({ page: 'flex-1 p-6', title: 'text-lg' });
const page: cssx.CompiledNativeStyle = styles.page;
const props: { readonly style: cssx.NativeStyle } = cssx.props(styles.page, styles.title);

void page;
void props;
`,
    );

    await runCommand(
      process.execPath,
      [
        join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2022',
        '--module',
        'NodeNext',
        '--moduleResolution',
        'NodeNext',
        sourcePath,
      ],
      fixtureDirectory,
    );
  });

  it('declares only approved dependencies in CSSX package manifests', async () => {
    for (const packageDirectory of packageDirectories) {
      const manifest = await readManifest(packageDirectory);
      for (const field of dependencyFields) {
        const dependencies = manifest[field] ?? {};
        for (const dependency of Object.keys(dependencies)) {
          expect(approvedDependencies.has(dependency), `${packageDirectory} ${field} includes ${dependency}`).toBe(
            true,
          );
        }
      }
    }
  });

  it('ships the Rust analyzer as an optional cross-platform dependency', async () => {
    const nativeManifest = await readManifest('packages/compiler-native');
    const unpluginManifest = await readManifest('packages/unplugin');

    expect(nativeManifest.main).toBe('./index.cjs');
    expect(nativeManifest.os).toBeUndefined();
    expect(nativeManifest.cpu).toBeUndefined();
    expect((nativeManifest as unknown as { files: string[] }).files).toEqual(['index.cjs', 'native/*.node']);
    expect(['workspace:*', `^${nativeManifest.version}`]).toContain(
      unpluginManifest.optionalDependencies?.['@cssxio/compiler-native'],
    );
  });

  it.each([
    ['darwin', 'arm64', 'cssx_compiler_node.darwin-arm64.node'],
    ['linux', 'x64', 'cssx_compiler_node.linux-x64.node'],
    ['win32', 'x64', 'cssx_compiler_node.win32-x64.node'],
  ])('selects the native binary for %s %s', async (platform, arch, binary) => {
    const loader = await readFile(join(workspaceRoot, 'packages/compiler-native/index.cjs'), 'utf8');
    const module = { exports: null as unknown, require: (path: string) => path };

    runInNewContext(loader, { module, process: { platform, arch } });

    expect(module.exports).toBe(`./native/${binary}`);
  });

  it('uses the Babel fallback on unsupported platforms or missing native files', async () => {
    const loader = await readFile(join(workspaceRoot, 'packages/compiler-native/index.cjs'), 'utf8');
    const unsupported = {
      exports: undefined as unknown,
      require: () => {
        throw new Error('unsupported platform should not load a native binary');
      },
    };

    runInNewContext(loader, {
      module: unsupported,
      process: { platform: 'linux', arch: 'arm64' },
    });
    expect(unsupported.exports).toBeNull();

    const missingBinary = {
      exports: undefined as unknown,
      require: () => {
        throw new Error('binary is not installed');
      },
    };
    runInNewContext(loader, {
      module: missingBinary,
      process: { platform: 'linux', arch: 'x64' },
    });
    expect(missingBinary.exports).toBeNull();
  });

  it('uses valid ranges for internal package dependencies', async () => {
    for (const packageDirectory of packageDirectories) {
      const manifest = await readManifest(packageDirectory);
      for (const field of dependencyFields) {
        for (const [dependency, version] of Object.entries(manifest[field] ?? {})) {
          if (dependency.startsWith('@cssxio/')) {
            expect(version, `${packageDirectory} ${field} ${dependency}`).toMatch(
              /^(workspace:(\^|\*)|[~^]?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/,
            );
          }
        }
      }
    }
  });

  it('ships clean packed tarballs with licenses, built exports, and rewritten workspace versions', async () => {
    const packDirectory = await mkdtemp(join(tmpdir(), 'cssx-packed-artifacts-'));
    const installDirectory = await mkdtemp(join(tmpdir(), 'cssx-packed-install-'));
    try {
      for (const packageDirectory of packageDirectories) {
        await runCommand('pnpm', ['pack', '--pack-destination', packDirectory], join(workspaceRoot, packageDirectory));
      }
      const tarballs = (await import('node:fs/promises')).readdir(packDirectory);
      for (const tarball of await tarballs) {
        const tarballPath = join(packDirectory, tarball);
        const listing = (await runCommand('tar', ['-tzf', tarballPath])).stdout.split('\n').filter(Boolean).sort();
        const manifest = JSON.parse(
          (await runCommand('tar', ['-xOzf', tarballPath, 'package/package.json'])).stdout,
        ) as PackageManifest;

        expect(listing).toContain('package/LICENSE');
        expect(listing).toContain('package/README.md');
        expect(listing).toContain('package/dist/index.js');
        expect(listing).toContain('package/dist/index.cjs');
        expect(listing).toContain('package/dist/index.d.ts');
        expect(listing.some((path) => path.startsWith('package/src/'))).toBe(false);
        expect(JSON.stringify(manifest)).not.toContain('workspace:');
        if (manifest.name === '@cssxio/compiler') {
          expect(listing).toContain('package/THIRD_PARTY_NOTICES.md');
        }
        if (manifest.name === '@cssxio/html') {
          expect(listing).toContain('package/dist/cssx.global.js');
        }
      }

      // The packed-consumer check intentionally installs offline. Seed its new runtime dependency from the
      // already-installed workspace copy so this contract does not depend on the developer's pnpm store cache.
      await runCommand(
        'pnpm',
        ['pack', '--pack-destination', packDirectory],
        join(workspaceRoot, 'packages/compiler/node_modules/semver'),
      );
      const cssxTarball = (await (await import('node:fs/promises')).readdir(packDirectory)).find((file) =>
        file.startsWith('cssxio-cssx-'),
      );
      const compilerTarball = (await (await import('node:fs/promises')).readdir(packDirectory)).find((file) =>
        file.startsWith('cssxio-compiler-'),
      );
      const semverTarball = (await (await import('node:fs/promises')).readdir(packDirectory)).find((file) =>
        file.startsWith('semver-'),
      );
      if (!cssxTarball || !compilerTarball || !semverTarball) {
        throw new Error('Expected CSSX runtime, compiler, and semver tarballs.');
      }
      await writeFile(
        join(installDirectory, 'package.json'),
        JSON.stringify({
          name: 'cssx-packed-consumer-fixture',
          private: true,
          dependencies: {
            '@cssxio/cssx': `file:${join(packDirectory, cssxTarball)}`,
            '@cssxio/compiler': `file:${join(packDirectory, compilerTarball)}`,
          },
        }),
      );
      await writeFile(
        join(installDirectory, 'pnpm-workspace.yaml'),
        `overrides:\n  semver: ${JSON.stringify(`file:${join(packDirectory, semverTarball)}`)}\n`,
      );
      await runCommand('pnpm', ['install', '--offline', '--ignore-scripts', '--dir', installDirectory]);
      await runCommand(
        process.execPath,
        [
          '--input-type=module',
          '--eval',
          'const compiler = await import("@cssxio/compiler"); const runtime = await import("@cssxio/cssx");\nif (typeof compiler.compileUtilities !== "function" || typeof runtime.props !== "function") {\n  process.exit(1);\n}',
        ],
        installDirectory,
      );
    } finally {
      await Promise.all([
        rm(packDirectory, { recursive: true, force: true }),
        rm(installDirectory, { recursive: true, force: true }),
      ]);
    }
  });

  it('cleans stale build output before packaging every publishable package', async () => {
    const staleFiles: string[] = [];
    try {
      for (const packageDirectory of packageDirectories) {
        const staleFile = join(workspaceRoot, packageDirectory, 'dist', '__cssx_stale_contract__.js');
        await writeFile(staleFile, 'stale build output');
        staleFiles.push(staleFile);
        await runCommand('npm', ['run', 'build'], join(workspaceRoot, packageDirectory));
        await expect(access(staleFile)).rejects.toThrow();
      }
    } finally {
      await Promise.all(staleFiles.map((path) => rm(path, { force: true })));
    }
  }, 90_000);

  it('records reproducible compiler source and artifact checksums in the published build', async () => {
    const manifest = JSON.parse(
      await readFile(join(workspaceRoot, 'packages/compiler/dist/BUILD_MANIFEST.json'), 'utf8'),
    ) as {
      readonly format: number;
      readonly sourceHash: string;
      readonly artifacts: Readonly<Record<string, string>>;
    };
    expect(manifest.format).toBe(1);
    expect(manifest.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.keys(manifest.artifacts)).toEqual(
      expect.arrayContaining(['dist/index.js', 'dist/index.cjs', 'dist/index.d.ts']),
    );
    expect(await compilerArtifactHashes()).toEqual(manifest.artifacts);
  });

  it('keeps published CSSX package graphs within the approved dependency set', async () => {
    for (const packageDirectory of packageDirectories) {
      const manifest = await readManifest(packageDirectory);
      const dependencies = {
        ...(manifest.dependencies ?? {}),
        ...(manifest.optionalDependencies ?? {}),
        ...(manifest.peerDependencies ?? {}),
      };
      expect(Object.keys(dependencies).every((dependency) => approvedDependencies.has(dependency))).toBe(true);
    }
  });

  it('pins all GitHub Actions workflow dependencies to immutable commit revisions', async () => {
    for (const workflow of [
      '.github/workflows/ci.yml',
      '.github/workflows/prepare-package-versions.yml',
      '.github/workflows/release-packages.yml',
    ]) {
      const content = await readFile(join(workspaceRoot, workflow), 'utf8');
      const actions = [...content.matchAll(/^\s*- uses:\s+[^@\s]+@([^\s#]+)/gm)].map((match) => match[1]);
      expect(actions.length, `${workflow} has no actions`).toBeGreaterThan(0);
      expect(actions.every((revision) => /^[a-f0-9]{40}$/i.test(revision ?? ''))).toBe(true);
    }
  });

  it('runs CI for pull requests without triggering another run on main pushes', async () => {
    const workflow = await readFile(join(workspaceRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toContain('  pull_request:');
    expect(workflow).toContain('  workflow_dispatch:');
    expect(workflow).not.toContain('\n  push:');
  });

  it('publishes prepared package versions without changing versions', async () => {
    const workflow = await readFile(join(workspaceRoot, '.github/workflows/release-packages.yml'), 'utf8');
    expect(workflow).toContain('name: Release packages');
    expect(workflow).toContain('package:');
    expect(workflow).toContain('default: auto');
    expect(workflow).toContain('- auto');
    expect(workflow).not.toContain('inputs.bump');
    expect(workflow).toContain('--bump patch --retry-existing-version true');
    expect(workflow).toContain('release_sha:');
    expect(workflow).toContain('registry.npmjs.org/$package_path');
    expect(workflow).toContain('if [ "$status" = 404 ]; then return 1; fi');
    expect(workflow).toContain('if [ "$status" != 200 ]; then');
    expect(workflow).toContain('git merge-base --is-ancestor');
    expect(workflow).toContain('needs.validate.outputs.release-sha');
    expect(workflow).toContain('run: git checkout --detach "$RELEASE_SHA"');
    expect(workflow).not.toContain('ref: ${{ needs.validate.outputs.release-sha }}');
    expect(workflow).toContain('pnpm test:release');
    expect(workflow).toContain('pnpm benchmark');
    expect(workflow).not.toContain('gh run list --workflow ci.yml');
    expect(workflow).toContain('--package "$PACKAGE"');
    expect(workflow).toContain('--retry-existing-version true');
    expect(workflow).not.toContain('retry_existing_version:');
    expect(workflow).not.toContain('requires-version-bump');
    expect(workflow).toContain('node-version: 24');
    expect(workflow).toContain('retry will create its missing package tag and update its commit release');
    expect(workflow).toContain('Skipping already-published');
    expect(workflow).toContain('Skipping existing tag');
    expect(workflow).toContain('Create or update GitHub Release');
    expect(workflow).toContain('gh release list --limit 1000 --json tagName');
    expect(workflow).toContain('gh release edit "$existing_release_tag"');
    expect(workflow).toContain('release_tag="release-$release_sha"');
    expect(workflow).toContain('--tag "$release_tag"');
    expect(workflow).toContain('gh release create "$release_tag"');
    expect(workflow).not.toContain('gh release create "$release_sha"');
    expect(workflow).toContain('--target "$release_sha"');
    expect(workflow).toContain('map(.name + "@" + .version)');
    expect(workflow).toContain('Changes since');
    expect(workflow).toContain('git log --first-parent');
    expect(workflow).not.toContain('release-plan.mjs apply');
    expect(workflow).not.toContain('gh pr create');
    expect(workflow).not.toContain('gh pr merge');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).not.toContain('dry_run');
    expect(workflow).not.toContain('wait_for_ci');
    expect(workflow).toContain('queue: max');
  });

  it('prepares changed package versions in a regular PR', async () => {
    const workflow = await readFile(join(workspaceRoot, '.github/workflows/prepare-package-versions.yml'), 'utf8');
    const planner = await readFile(join(workspaceRoot, 'scripts/prepare-package-versions/plan.mjs'), 'utf8');
    const validator = await readFile(join(workspaceRoot, 'scripts/prepare-package-versions/validate.mjs'), 'utf8');
    const applier = await readFile(join(workspaceRoot, 'scripts/prepare-package-versions/apply.mjs'), 'utf8');
    expect(workflow).toContain('name: Prepare package versions');
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toContain('bump:');
    expect(workflow).toContain('default: patch');
    expect(workflow).toContain('node scripts/prepare-package-versions/plan.mjs');
    expect(planner).toContain("'--package', 'auto', '--bump', bump");
    expect(workflow).toContain('Check planned versions are unpublished');
    expect(workflow).toContain('node scripts/prepare-package-versions/validate.mjs');
    expect(validator).toContain("'ls-remote'");
    expect(validator).toContain('https://registry.npmjs.org/');
    expect(validator).toContain('response.status === 404');
    expect(validator).toContain('response.status !== 200');
    expect(workflow).toContain('permission-contents: write');
    expect(workflow).toContain('permission-pull-requests: write');
    expect(workflow).toContain('node scripts/prepare-package-versions/apply.mjs');
    expect(applier).toContain("'apply', '--input', planPath");
    expect(workflow).toContain('gh pr create');
    expect(workflow).toContain('--base main');
    expect(workflow).not.toContain('gh pr merge');
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
  });

  it('keeps the built runtime and a fixed generated-CSS fixture within budget', async () => {
    // Keep the public recipe runtime close to the currently measured ESM and CJS artifacts.
    await expectArtifactWithinBudget('packages/cssx/dist/index.js', { raw: 2_800, gzip: 1_200, brotli: 1_100 });
    await expectArtifactWithinBudget('packages/cssx/dist/index.cjs', { raw: 3_300, gzip: 1_450, brotli: 1_300 });

    const runnerPath = join(fixtureDirectory, 'compile-fixture.mjs');
    await writeFile(
      runnerPath,
      `import { compileStyleMap, serializeCss } from '@cssxio/compiler';\nconst result = await compileStyleMap({ button: 'inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700', disabled: 'opacity-50' });\nprocess.stdout.write(JSON.stringify({ css: serializeCss(result.rules), ruleCount: result.rules.length }));\n`,
    );

    const result = await runNode(runnerPath);
    const output = JSON.parse(result.stdout) as { css: string; ruleCount: number };
    const css = Buffer.from(output.css);

    expect(output.ruleCount).toBe(1);
    expect(css.byteLength).toBeLessThanOrEqual(2_000);
    expect(gzipSync(css).byteLength).toBeLessThanOrEqual(750);
    expect(
      brotliCompressSync(css, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).byteLength,
    ).toBeLessThanOrEqual(650);
  });

  it('keeps the Astro example composite-class output with the default baseline within budget', async () => {
    const exampleNodeModules = join(workspaceRoot, 'examples/astro/node_modules');
    let createdExampleLink = false;
    try {
      await access(exampleNodeModules);
    } catch {
      await symlink(join(workspaceRoot, 'packages/docs/node_modules'), exampleNodeModules, 'dir');
      createdExampleLink = true;
    }
    try {
      await runCommand(join(exampleNodeModules, '.bin/astro'), ['build'], join(workspaceRoot, 'examples/astro'), {
        NODE_ENV: 'production',
        CSSX_BUILD_ID: 'contract',
      });
      const html = await readFile(join(workspaceRoot, 'examples/astro/dist/index.html'));
      const css = await readFile(join(workspaceRoot, 'examples/astro/dist/assets/cssx.css'));
      const htmlText = html.toString('utf8');
      const classValues = [...htmlText.matchAll(/class="([^"]*)"/g)].map((match) => match[1] ?? '');
      const cssxClassValues = classValues.filter((classNames) => classNames.length > 0);

      expect(cssxClassValues.length).toBeGreaterThan(0);
      expect(
        cssxClassValues.every((classNames) =>
          classNames.split(' ').every((className) => /^s[0-9A-Za-z]+x?-b[A-Za-z0-9_-]{1,64}$/.test(className)),
        ),
      ).toBe(true);
      expect(htmlText).not.toContain('class="rounded-md');
      expect(gzipSync(html).byteLength + gzipSync(css).byteLength).toBeLessThan(2_300);
    } finally {
      if (createdExampleLink) {
        await rm(exampleNodeModules, { force: true });
      }
    }
  }, 60_000);

  it('keeps compiler, transform, and adapter artifacts within their release budgets', async () => {
    const adapterChunk = (await readdir(join(workspaceRoot, 'packages/unplugin/dist'))).find((file) =>
      /^chunk-[A-Z0-9]+\.js$/.test(file),
    );
    if (!adapterChunk) {
      throw new Error('Expected the unplugin shared adapter chunk.');
    }
    // The pinned Tailwind candidate table is large in raw form but compresses well for package consumers.
    // Keep gzip and Brotli headroom for Node 22's platform-specific compression output.
    // Corner-shape token validation adds a small compiler cost to the package artifact.
    await expectArtifactWithinBudget('packages/compiler/dist/index.js', {
      raw: 3_150_000,
      gzip: 211_300,
      brotli: 118_450,
    });
    await expectArtifactWithinBudget('packages/compiler/dist/index.cjs', {
      raw: 3_150_000,
      gzip: 211_300,
      brotli: 118_450,
    });
    // Per-build scopes add generated ID resolution and allocator wrapping to production transforms.
    await expectArtifactWithinBudget('packages/babel-plugin/dist/index.js', {
      raw: 23_500,
      gzip: 7_700,
      brotli: 6_900,
    });
    await expectArtifactWithinBudget('packages/babel-plugin/dist/index.cjs', {
      raw: 24_200,
      gzip: 7_900,
      brotli: 7_100,
    });
    await expectArtifactWithinBudget(`packages/unplugin/dist/${adapterChunk}`, {
      raw: 36_500,
      gzip: 13_800,
      brotli: 12_400,
    });
    await expectArtifactWithinBudget('packages/unplugin/dist/index.cjs', {
      // Development traces, multi-app HMR coordination, and per-build scopes share this adapter path.
      // Svelte component AST traversal adds a small adapter cost without changing cold-import behavior.
      raw: 90_000,
      gzip: 30_000,
      brotli: 26_000,
    });
  }, 30_000);

  it('cold-imports compiler, transform, and adapter packages within the release ceiling', async () => {
    const runnerPath = join(fixtureDirectory, 'cold-import.mjs');
    await writeFile(
      runnerPath,
      `const started = performance.now();\nawait Promise.all([import('@cssxio/compiler'), import('@cssxio/babel-plugin'), import('@cssxio/unplugin')]);\nprocess.stdout.write(String(performance.now() - started));\n`,
    );
    const result = await runNode(runnerPath);
    const elapsed = Number(result.stdout);

    expect(Number.isFinite(elapsed)).toBe(true);
    expect(elapsed).toBeLessThan(2_000);
  });

  it('builds the Astro documentation with its CSSX stylesheet', async () => {
    const html = await readFile(join(workspaceRoot, 'packages/docs/dist/index.html'), 'utf8');
    const css = await readFile(join(workspaceRoot, 'packages/docs/dist/assets/cssx.css'), 'utf8');
    const docs = await readFile(join(workspaceRoot, 'packages/docs/dist/docs/index.html'), 'utf8');

    expect(html).toContain('href="/assets/cssx.css"');
    expect(html).toContain('Leanest style engine in the internet for your ultrafast applications.');
    expect(docs).toContain('CSSX utility reference');
    expect(css).toContain('background-color:');
    expect(css).toContain('border-style:solid');
    expect(css).toContain('padding:');
  });
});
