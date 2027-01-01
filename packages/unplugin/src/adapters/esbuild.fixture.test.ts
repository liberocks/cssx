import { build, context } from 'esbuild';
import type { Plugin } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';

import cssxEsbuild from './esbuild';

describe('CSSX esbuild fixture', () => {
  it('keeps explicitly selected package CSS with dynamically imported components', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-package-styles-'));
    const packageSource = join(root, 'package-source');
    const packageRoot = join(root, 'node_modules', '@fixture', 'ui');
    const packDirectory = join(root, 'pack');
    try {
      await Promise.all([
        mkdir(join(packageSource, 'dist'), { recursive: true }),
        mkdir(join(root, 'node_modules'), { recursive: true }),
        mkdir(packDirectory, { recursive: true }),
      ]);
      await writeFile(
        join(root, 'main.ts'),
        `export const loadButton = () => import('@fixture/ui').then(({ default: Button }) => Button);`,
      );
      await writeFile(
        join(packageSource, 'package.json'),
        JSON.stringify({
          name: '@fixture/ui',
          version: '1.0.0',
          type: 'module',
          exports: { '.': './dist/index.js' },
          files: ['dist'],
          sideEffects: ['./dist/cssx.css'],
          cssx: { manifest: './dist/cssx.styles.json' },
        }),
      );
      await writeFile(join(packageSource, 'dist', 'index.js'), 'export default function Button() {}');
      await writeFile(join(packageSource, 'dist', 'cssx.css'), '.ui-button{background-color:var(--color-brand);}');
      await writeFile(
        join(packageSource, 'dist', 'cssx.styles.json'),
        JSON.stringify({
          formatVersion: 1,
          package: { name: '@fixture/ui', version: '1.0.0' },
          namespace: 'ui-',
          tokens: { '--color-brand': '#234567' },
          styleDependencies: [],
          classes: { 'ui-button': 'a'.repeat(64) },
          recipes: { button: ['ui-button'] },
          styles: ['./dist/cssx.css'],
        }),
      );
      const tarballName = execFileSync('npm', ['pack', '--silent', '--pack-destination', packDirectory], {
        cwd: packageSource,
        encoding: 'utf8',
        env: { ...process.env, npm_config_cache: join(root, 'npm-cache'), npm_config_offline: 'true' },
      }).trim();
      await mkdir(packageRoot, { recursive: true });
      execFileSync('tar', [
        '-xzf',
        join(packDirectory, basename(tarballName)),
        '-C',
        packageRoot,
        '--strip-components=1',
      ]);

      const result = await build({
        absWorkingDir: root,
        bundle: true,
        entryPoints: ['main.ts'],
        format: 'esm',
        metafile: true,
        outdir: 'dist',
        splitting: true,
        plugins: [
          cssxEsbuild({
            mode: 'production',
            packageStyles: ['@fixture/ui'],
            theme: '@theme reference { --color-brand: #789abc; }',
            preflight: false,
            sourceMap: false,
          }),
        ],
        treeShaking: true,
        write: false,
      });
      const css = result.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text ?? '';
      const entry = result.outputFiles?.find((file) => file.path.endsWith('/main.js'))?.text ?? '';

      expect(result.outputFiles?.filter((file) => file.path.endsWith('.js'))).toHaveLength(2);
      expect(entry).toContain('import(');
      expect(css).toContain('.ui-button{background-color:var(--color-brand);}');
      expect(css).toContain('--color-brand:#789abc');

      const externalResult = await build({
        absWorkingDir: root,
        bundle: true,
        entryPoints: ['main.ts'],
        external: ['@fixture/ui'],
        format: 'esm',
        metafile: true,
        outdir: 'external-dist',
        splitting: true,
        plugins: [
          cssxEsbuild({
            mode: 'production',
            packageStyles: ['@fixture/ui'],
            theme: '@theme reference { --color-brand: #789abc; }',
            preflight: false,
            sourceMap: false,
          }),
        ],
        treeShaking: true,
        write: false,
      });
      const externalCss = externalResult.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text ?? '';
      const externalEntry = externalResult.outputFiles?.find((file) => file.path.endsWith('/main.js'))?.text ?? '';

      expect(externalEntry).toContain('@fixture/ui');
      expect(externalCss).toContain('.ui-button{background-color:var(--color-brand);}');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('adds CSS to a real in-memory esbuild output', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-'));
    try {
      const entry = join(root, 'main.ts');
      await writeFile(
        entry,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-2 bg-red-500' });",
      );
      const result = await build({
        absWorkingDir: root,
        bundle: true,
        entryPoints: [entry],
        format: 'esm',
        metafile: true,
        outdir: 'dist',
        plugins: [cssxEsbuild({ cssFileName: 'assets/cssx.css' })],
        write: false,
      });
      const css = result.outputFiles?.find((file) => file.path.endsWith('assets/cssx.css'));
      const map = result.outputFiles?.find((file) => file.path.endsWith('assets/cssx.css.map'));

      expect(result.outputFiles?.[0]?.text).not.toContain('@cssxio/cssx');
      expect(result.outputFiles?.map((file) => file.path)).toContain(join(root, 'dist', 'assets', 'cssx.css'));
      expect(css?.text).toContain('padding:calc(0.25rem * 2)');
      expect(css?.text).toContain('background-color:oklch(63.71% 0.237 25.331)');
      expect(
        (JSON.parse(map?.text ?? '') as { sources: string[] }).sources.some(
          (source) => source.endsWith('/main.ts') || source === 'main.ts',
        ),
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('updates and removes the extracted CSS asset across native esbuild rebuilds', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-rebuild-'));
    const entry = join(root, 'main.ts');
    const styles = join(root, 'styles.ts');
    const buildContext = await context({
      absWorkingDir: root,
      bundle: true,
      entryPoints: [entry],
      format: 'esm',
      outdir: 'dist',
      plugins: [cssxEsbuild()],
      write: false,
    });
    try {
      await writeFile(entry, "export { styles } from './styles.ts';");
      await writeFile(
        styles,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-4' });",
      );
      const first = await buildContext.rebuild();
      expect(first.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text).toContain(
        'padding:calc(0.25rem * 4)',
      );

      await writeFile(
        styles,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'bg-red-500' });",
      );
      const updated = await buildContext.rebuild();
      const updatedCss = updated.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text ?? '';
      expect(updatedCss).toContain('background-color:oklch(63.71% 0.237 25.331)');
      expect(updatedCss).not.toContain('padding:calc(0.25rem * 4)');

      await writeFile(entry, 'export const noStyles = true;');
      const removed = await buildContext.rebuild();
      expect(removed.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text).toContain(
        'box-sizing:border-box',
      );
    } finally {
      await buildContext.dispose();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('uses explicit development mode for stable selectors and skips manifest writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-development-'));
    const entry = join(root, 'main.ts');
    const buildContext = await context({
      absWorkingDir: root,
      bundle: true,
      entryPoints: [entry],
      format: 'esm',
      outdir: 'dist',
      plugins: [
        cssxEsbuild({ mode: 'development', coordination: 'manifest', manifestPath: join(root, 'classes.json') }),
      ],
      write: false,
    });
    try {
      await writeFile(entry, "import { sx } from '@cssxio/cssx'; export const className = sx('p-4');");
      const first = await buildContext.rebuild();
      const firstJs = first.outputFiles?.find((file) => file.path.endsWith('.js'))?.text ?? '';
      expect(firstJs).toMatch(/d[a-z0-9]+/);
      expect(first.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text).toContain(
        'padding:calc(0.25rem * 4)',
      );

      await writeFile(entry, "import { sx } from '@cssxio/cssx'; export const className = sx('p-8');");
      const second = await buildContext.rebuild();
      const secondJs = second.outputFiles?.find((file) => file.path.endsWith('.js'))?.text ?? '';
      expect(secondJs.match(/d[a-z0-9]+/)?.[0]).toBe(firstJs.match(/d[a-z0-9]+/)?.[0]);
      expect(second.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text).toContain(
        'padding:calc(0.25rem * 8)',
      );
      await expect(readFile(join(root, 'classes.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await buildContext.dispose();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('updates extracted CSS through native esbuild watch mode', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-watch-'));
    const entry = join(root, 'main.ts');
    const output = join(root, 'dist');
    let completedBuilds = 0;
    let resolveBuild: (() => void) | undefined;
    const observer: Plugin = {
      name: 'cssx-watch-observer',
      setup(build) {
        build.onEnd(() => {
          completedBuilds++;
          resolveBuild?.();
          resolveBuild = undefined;
        });
      },
    };
    const buildContext = await context({
      absWorkingDir: root,
      bundle: true,
      entryPoints: [entry],
      format: 'esm',
      outdir: 'dist',
      plugins: [cssxEsbuild(), observer],
    });
    const nextBuild = () => {
      const expected = completedBuilds + 1;
      return new Promise<void>((resolvePromise, reject) => {
        if (completedBuilds >= expected) {
          return resolvePromise();
        }
        const timeout = setTimeout(() => reject(new Error('esbuild watch rebuild timed out.')), 10_000);
        resolveBuild = () => {
          clearTimeout(timeout);
          resolvePromise();
        };
      });
    };
    try {
      await writeFile(
        entry,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-4' });",
      );
      const initial = nextBuild();
      await buildContext.watch();
      await initial;
      expect(await readFile(join(output, 'cssx.css'), 'utf8')).toContain('padding:calc(0.25rem * 4)');

      const rebuilt = nextBuild();
      await writeFile(
        entry,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'bg-red-500' });",
      );
      await rebuilt;
      const css = await readFile(join(output, 'cssx.css'), 'utf8');
      expect(css).toContain('background-color:oklch(63.71% 0.237 25.331)');
      expect(css).not.toContain('padding:calc(0.25rem * 4)');
    } finally {
      await buildContext.dispose();
      await rm(root, { recursive: true, force: true });
    }
  }, 15_000);

  it('uses manifest coordination for independent esbuild source transforms', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-manifest-'));
    try {
      const entry = join(root, 'main.ts');
      await writeFile(
        entry,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-4' });",
      );
      const result = await build({
        absWorkingDir: root,
        bundle: true,
        entryPoints: [entry],
        format: 'esm',
        metafile: true,
        outdir: 'dist',
        plugins: [
          cssxEsbuild({
            naming: 'source',
            coordination: 'manifest',
            manifestPath: join(root, '.cssx', 'classnames.json'),
            preflight: false,
            sourceMap: false,
          }),
        ],
        write: false,
      });

      expect(result.outputFiles?.find((file) => file.path.endsWith('cssx.css'))?.text).toMatch(
        /padding:calc\(0\.25rem \* 4\);?/,
      );
      expect(await readFile(join(root, '.cssx', 'classnames.json'), 'utf8')).toContain('s0x');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('handles esbuild host edge cases for missing metadata, collisions, and disk output', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-esbuild-host-'));
    const entry = join(root, 'entry.jsx');
    let onLoad: ((args: { path: string }) => Promise<unknown>) | undefined;
    let onEnd: ((result: any) => Promise<void>) | undefined;
    const build: any = {
      initialOptions: { absWorkingDir: root, outdir: 'dist', write: false },
      onLoad(_options: unknown, callback: (args: { path: string }) => Promise<unknown>) {
        onLoad = callback;
      },
      onEnd(callback: (result: any) => Promise<void>) {
        onEnd = callback;
      },
    };
    try {
      await writeFile(
        entry,
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-4' });",
      );
      cssxEsbuild().setup(build);
      await onEnd?.({});
      await onLoad?.({ path: entry });

      await onEnd?.({ metafile: { inputs: { 'entry.jsx': {} } } });
      const assetPath = join(root, 'dist', 'cssx.css');
      await expect(
        onEnd?.({ metafile: { inputs: { 'entry.jsx': {} } }, outputFiles: [{ path: assetPath }] }),
      ).rejects.toThrow('CSS asset collision');

      build.initialOptions.write = true;
      await onEnd?.({ metafile: { inputs: { 'entry.jsx': {} } } });
      expect(await readFile(assetPath, 'utf8')).toContain('padding:calc(0.25rem * 4)');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
