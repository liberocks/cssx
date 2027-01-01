import { mkdtemp, mkdir, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { installFakeMdxCompiler } from '../../test-support/install-fake-mdx';
import { canonicalPathSync } from '../core/canonical-path';
import { developmentPluginOptions } from '../core/options';
import { compileCssxStylesheet } from '../native/stylesheet';
import {
  getCachedProjectScanSourceModules,
  getProjectScanCacheMetrics,
  getProjectScanClassNameAllocator,
  releaseProjectScan,
  retainProjectScan,
  scanProjectCssxSourceModules,
  updateProjectScanModule,
} from './project-scan';
import { transformCssxModule } from './transform';

describe('project source scanning', () => {
  it('collects CSSX styles from Svelte components during project scans', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-svelte-'));
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(
        join(root, 'src', 'Button.svelte'),
        `<script>import { sx } from '@cssxio/cssx';</script><button class={sx('rounded px-4')}>CSSX</button>`,
      );

      const modules = await scanProjectCssxSourceModules(root, { stableClassNames: true });
      const stylesheet = await compileCssxStylesheet(modules, undefined, undefined, false);

      expect(modules).toHaveLength(1);
      expect(modules[0]?.candidates).toHaveProperty('rounded');
      expect(modules[0]?.candidates).toHaveProperty('px-4');
      expect(stylesheet.css).toContain('border-radius:0.25rem');
      expect(stylesheet.css).toContain('padding-left:calc(0.25rem * 4)');
    } finally {
      releaseProjectScan(root, { stableClassNames: true });
      await rm(root, { recursive: true, force: true });
    }
  });

  it('emits source-addressed aliases for every CSSX module in the project', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-'));
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(
        join(root, 'src', 'server-component.tsx'),
        'import { sx } from "@cssxio/cssx"; export const className = sx("min-h-screen bg-white");',
      );
      const modules = await scanProjectCssxSourceModules(root, { stableClassNames: true });
      const [module] = modules;
      expect(module).toBeDefined();

      const aliases = Object.keys(module!.composites ?? {});
      expect(aliases).toHaveLength(1);
      const stylesheet = await compileCssxStylesheet(modules, undefined, undefined, false);
      expect(stylesheet.css).toContain(`.${aliases[0]!}`);
      expect(stylesheet.css).toContain('min-height:100vh');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps production source-scan metadata in sync when the environment build ID changes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-build-id-'));
    const options = { naming: 'source' as const };
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(
        join(root, 'src', 'component.tsx'),
        'import { sx } from "@cssxio/cssx"; export const className = sx("p-4");',
      );

      vi.stubEnv('CSSX_BUILD_ID', 'first-build');
      const first = await scanProjectCssxSourceModules(root, options);
      vi.stubEnv('CSSX_BUILD_ID', 'second-build');
      const second = await scanProjectCssxSourceModules(root, options);

      expect(Object.keys(first[0]?.composites ?? {})).toEqual([expect.stringContaining('-bfirst-build')]);
      expect(Object.keys(second[0]?.composites ?? {})).toEqual([expect.stringContaining('-bsecond-build')]);
      expect(getProjectScanCacheMetrics(root, options)).toMatchObject({ transformedFiles: 1, cacheHits: 0 });
    } finally {
      vi.unstubAllEnvs();
      releaseProjectScan(root, { ...options, buildId: 'first-build' });
      releaseProjectScan(root, { ...options, buildId: 'second-build' });
      await rm(root, { recursive: true, force: true });
    }
  });

  it('scans serial classes with manifest coordination and preserves the shared allocator snapshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-manifest-'));
    const manifestPath = join(root, '.cssx', 'classnames.json');
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(
        join(root, 'src', 'server-component.tsx'),
        'import { sx } from "@cssxio/cssx"; export const className = sx("min-h-screen bg-white");',
      );
      await writeFile(join(root, 'AGENTS.md'), '# Instructions with ! punctuation');

      const modules = await scanProjectCssxSourceModules(root, {
        naming: 'serial',
        coordination: 'manifest',
        manifestPath,
        buildId: 'project-build',
      });
      const [module] = modules;
      expect(module).toBeDefined();
      expect(Object.keys(module!.composites ?? {})).toEqual(['s0x-bproject-build']);
      expect(await readFile(manifestPath, 'utf8')).toContain('s0x');
      await expect(
        updateProjectScanModule(
          root,
          join(root, 'src', 'server-component.tsx'),
          {
            coordination: 'manifest',
            manifestPath,
          },
          null,
        ),
      ).resolves.toBe(false);
      const stylesheet = await compileCssxStylesheet(modules, undefined, undefined, false);
      expect(stylesheet.css).toContain('.s0x-bproject-build');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('collects MDX modules through manifest coordination', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-manifest-mdx-'));
    const manifestPath = join(root, '.cssx', 'classnames.json');
    const source = `import { sx } from "@cssxio/cssx"; export const className = sx("p-4");`;
    try {
      await installFakeMdxCompiler(root, source);
      await writeFile(join(root, 'content.mdx'), source);

      const modules = await scanProjectCssxSourceModules(root, {
        naming: 'source',
        coordination: 'manifest',
        manifestPath,
        sourceMap: false,
        preflight: false,
      });

      expect(modules).toHaveLength(1);
      expect(modules[0]?.candidates).toHaveProperty('p-4');
      expect(await readFile(manifestPath, 'utf8')).toContain('s0x');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('ignores source files without CSSX imports, including MDX files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-empty-'));
    try {
      await writeFile(join(root, 'plain.ts'), 'export const plain = true;');
      await writeFile(join(root, 'content.mdx'), '# Ordinary Markdown');
      await writeFile(join(root, 'content.md'), '# More ordinary Markdown');

      await expect(scanProjectCssxSourceModules(root, {})).resolves.toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reuses unchanged source metadata and refreshes changed and deleted files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-'));
    const source = join(root, 'src', 'component.tsx');
    const options = { naming: 'source' as const, stableClassNames: true, className: { variant: 'random' as const } };
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(source, `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`);
      await mkdir(join(root, '.open-next'), { recursive: true });
      await writeFile(
        join(root, '.open-next', 'handler.mjs'),
        `import { sx } from '@cssxio/cssx'; export const className = sx('p-1');`,
      );
      expect(getCachedProjectScanSourceModules(root, options)).toBeUndefined();
      const first = await scanProjectCssxSourceModules(root, options);
      expect(getCachedProjectScanSourceModules(root, options)?.[0]).toBe(first[0]);
      const firstClass = first[0]?.composites && Object.keys(first[0].composites)[0];
      expect(first[0]?.candidates).toHaveProperty('p-4');
      expect(first).toHaveLength(1);

      const unchanged = await scanProjectCssxSourceModules(root, options);
      expect(unchanged[0]).toBe(first[0]);

      const oldSource = `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`;
      const changedSource = `import { sx } from '@cssxio/cssx'; export const className = sx('p-8');`;
      await writeFile(source, changedSource);
      const staleTransform = await transformCssxModule(oldSource, source, {
        ...options,
        stableClassNameFileName: 'src/component.tsx',
      });
      await expect(updateProjectScanModule(root, source, options, staleTransform, oldSource)).resolves.toBe(false);
      expect(getCachedProjectScanSourceModules(root, options)?.[0]?.candidates).toHaveProperty('p-4');

      const transformed = await transformCssxModule(changedSource, source, {
        ...options,
        stableClassNameFileName: 'src/component.tsx',
      });
      await expect(updateProjectScanModule(root, source, options, transformed, changedSource)).resolves.toBe(true);
      const changed = await scanProjectCssxSourceModules(root, options);
      expect(changed[0]?.candidates).toHaveProperty('p-8');
      expect(changed[0]?.composites).toHaveProperty(firstClass!);

      await writeFile(source, changedSource);
      await scanProjectCssxSourceModules(root, options);
      await rm(source);
      await expect(updateProjectScanModule(root, source, options, null)).resolves.toBe(true);

      await writeFile(source, changedSource);
      await scanProjectCssxSourceModules(root, options);
      await rm(source);
      const deletedDuringUpdate = updateProjectScanModule(root, source, options, null);
      releaseProjectScan(root, options);
      await expect(deletedDuringUpdate).resolves.toBe(false);
      await expect(scanProjectCssxSourceModules(root, options)).resolves.toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reuses persistent content-addressed metadata across restarts and invalidates only changed sources', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-persistent-'));
    const sourceDirectory = join(root, 'src');
    const editedSource = join(sourceDirectory, 'component.tsx');
    const unrelatedSource = join(sourceDirectory, 'sidebar.tsx');
    const dynamicSource = join(sourceDirectory, 'dynamic.tsx');
    const dependencySource = join(sourceDirectory, 'dynamic-utilities.ts');
    const addedSource = join(sourceDirectory, 'new-component.tsx');
    const options = developmentPluginOptions({
      cacheDirectory: '.local-cssx-cache',
      sourceMap: false,
      preflight: false,
    });
    const component = (utility: string) =>
      `import { sx } from '@cssxio/cssx'; export const className = sx('${utility}');`;
    try {
      await mkdir(sourceDirectory, { recursive: true });
      await writeFile(editedSource, component('p-4'));
      await writeFile(unrelatedSource, component('m-2'));
      await writeFile(dependencySource, `export default 'p-1';`);
      await writeFile(
        dynamicSource,
        `import { sx } from '@cssxio/cssx'; const loadUtility = () => import('./dynamic-utilities'); export const className = sx(loadUtility());`,
      );

      const clean = await scanProjectCssxSourceModules(root, options);
      const cleanCss = await compileCssxStylesheet(clean, undefined, undefined, false, undefined, false, root, true);
      expect(clean).toHaveLength(3);
      expect(clean.find(({ id }) => id === canonicalPathSync(dynamicSource))?.candidates).toEqual({});
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 0, transformedFiles: 4 });
      expect(cleanCss.css).toContain('calc(0.25rem * 4)');
      expect(cleanCss.css).toContain('calc(0.25rem * 2)');

      releaseProjectScan(root, options);
      const warmRestart = await scanProjectCssxSourceModules(root, options);
      const warmCss = await compileCssxStylesheet(
        warmRestart,
        undefined,
        undefined,
        false,
        undefined,
        false,
        root,
        true,
      );
      expect(warmRestart).toEqual(clean);
      expect(warmCss.css).toBe(cleanCss.css);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 4, transformedFiles: 0 });

      await writeFile(addedSource, component('p-1'));
      const withAddedComponent = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 5, cacheHits: 4, transformedFiles: 1 });
      expect(withAddedComponent.some(({ candidates }) => 'p-1' in candidates)).toBe(true);
      await rm(addedSource);
      const withoutAddedComponent = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 4, transformedFiles: 0 });
      expect(withoutAddedComponent.some(({ candidates }) => 'p-1' in candidates)).toBe(false);

      await writeFile(dependencySource, `export default 'p-24';`);
      const changedDynamicDependency = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 3, transformedFiles: 1 });
      expect(changedDynamicDependency.some(({ candidates }) => 'p-24' in candidates)).toBe(false);

      await writeFile(editedSource, component('dark:p-8'));
      const incrementallyEdited = await scanProjectCssxSourceModules(root, options);
      const editedCss = await compileCssxStylesheet(
        incrementallyEdited,
        undefined,
        undefined,
        false,
        undefined,
        false,
        root,
        true,
      );
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 3, transformedFiles: 1 });
      expect(editedCss.css).not.toContain('calc(0.25rem * 4)');
      expect(editedCss.css).toContain('calc(0.25rem * 8)');
      expect(editedCss.css).toContain('calc(0.25rem * 2)');
      expect(incrementallyEdited.find(({ id }) => id === canonicalPathSync(editedSource))?.candidates).toHaveProperty(
        'dark:p-8',
      );

      const renamedSource = join(sourceDirectory, 'renamed-component.tsx');
      await rename(editedSource, renamedSource);
      const renamed = await scanProjectCssxSourceModules(root, options);
      const renamedCss = await compileCssxStylesheet(
        renamed,
        undefined,
        undefined,
        false,
        undefined,
        false,
        root,
        true,
      );
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 4, cacheHits: 3, transformedFiles: 1 });
      expect(renamedCss.css).toBe(editedCss.css);
      expect(renamedCss.css).toContain('calc(0.25rem * 8)');

      await rm(unrelatedSource);
      const withoutSidebar = await scanProjectCssxSourceModules(root, options);
      const withoutSidebarCss = await compileCssxStylesheet(
        withoutSidebar,
        undefined,
        undefined,
        false,
        undefined,
        false,
        root,
        true,
      );
      expect(withoutSidebar.some(({ id }) => id === canonicalPathSync(unrelatedSource))).toBe(false);
      expect(withoutSidebarCss.css).not.toContain('calc(0.25rem * 2)');
      expect(withoutSidebarCss.css).toContain('calc(0.25rem * 8)');

      await rm(renamedSource);
      const withoutComponent = await scanProjectCssxSourceModules(root, options);
      const withoutComponentCss = await compileCssxStylesheet(
        withoutComponent,
        undefined,
        undefined,
        false,
        undefined,
        false,
        root,
        true,
      );
      expect(withoutComponent.some(({ candidates }) => 'dark:p-8' in candidates)).toBe(false);
      expect(withoutComponentCss.css).not.toContain('calc(0.25rem * 8)');
      expect(withoutComponent).toHaveLength(1);
    } finally {
      releaseProjectScan(root, options);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('invalidates persistent metadata when theme, transform options, or compiler target changes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-invalidation-'));
    const source = join(root, 'src', 'component.tsx');
    const themeFile = join(root, 'theme.css');
    const options = developmentPluginOptions({
      cacheDirectory: '.local-cssx-cache',
      themeFile,
      sourceMap: false,
      preflight: false,
    });
    try {
      // The release test command forces the JavaScript compiler fallback for
      // the process. Start this cache invalidation check in the optional-native
      // target explicitly, then switch to JavaScript below.
      vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '');
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(source, `import { sx } from '@cssxio/cssx'; export const className = sx('bg-brand');`);
      await writeFile(themeFile, '@theme reference { --color-brand: red; }');
      const first = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)?.transformedFiles).toBe(1);

      await writeFile(themeFile, '@theme reference { --color-brand: blue; }');
      const themed = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 0, transformedFiles: 1 });
      const themedCss = await compileCssxStylesheet(
        themed,
        await readFile(themeFile, 'utf8'),
        undefined,
        false,
        undefined,
        false,
      );
      expect(themedCss.css).toContain('--color-brand:blue');
      expect(themed[0]?.candidates).toEqual(first[0]?.candidates);

      const changedOptions = { ...options, darkMode: 'class' as const };
      await scanProjectCssxSourceModules(root, changedOptions);
      expect(getProjectScanCacheMetrics(root, changedOptions)).toEqual({
        files: 1,
        cacheHits: 0,
        transformedFiles: 1,
      });

      vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '1');
      const javascriptTarget = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 0, transformedFiles: 1 });
      expect(javascriptTarget[0]?.candidates).toEqual(themed[0]?.candidates);
      releaseProjectScan(root, options);
      const warmedJavascriptTarget = await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 1, transformedFiles: 0 });
      expect(warmedJavascriptTarget).toEqual(javascriptTarget);
    } finally {
      vi.unstubAllEnvs();
      releaseProjectScan(root, options);
      releaseProjectScan(root, { ...options, darkMode: 'class' });
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rebuilds safely after a corrupt, incompatible, or compiler-version cache file', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-corrupt-'));
    const source = join(root, 'src', 'component.tsx');
    const cacheDirectory = join(root, '.local-cssx-cache');
    const options = developmentPluginOptions({ cacheDirectory: '.local-cssx-cache', sourceMap: false });
    const cacheFile = async () =>
      join(
        cacheDirectory,
        (await readdir(cacheDirectory)).find((name) => name.endsWith('.json'))!,
      );
    const forceRebuild = async () => {
      releaseProjectScan(root, options);
      const modules = await scanProjectCssxSourceModules(root, options);
      expect(modules).toHaveLength(1);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 0, transformedFiles: 1 });
    };
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(source, `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`);
      await scanProjectCssxSourceModules(root, options);

      await writeFile(await cacheFile(), '{ invalid json');
      await forceRebuild();

      const staleFormat = JSON.parse(await readFile(await cacheFile(), 'utf8')) as { formatVersion: number };
      staleFormat.formatVersion++;
      await writeFile(await cacheFile(), JSON.stringify(staleFormat));
      await forceRebuild();

      const staleCompiler = JSON.parse(await readFile(await cacheFile(), 'utf8')) as { compilerVersion: string };
      staleCompiler.compilerVersion = '0.0.0-old';
      await writeFile(await cacheFile(), JSON.stringify(staleCompiler));
      await forceRebuild();
    } finally {
      releaseProjectScan(root, options);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('supports disabling disk persistence and fingerprints edits to MDX extensions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-extensions-'));
    const mdxSource = join(root, 'content.mdx');
    const compilerEntry = join(root, 'node_modules', '@mdx-js', 'mdx', 'index.js');
    const disabledOptions = developmentPluginOptions({
      cacheDirectory: '.disabled-cssx-cache',
      persistentCache: false,
      sourceMap: false,
    });
    const options = developmentPluginOptions({ cacheDirectory: '.mdx-cssx-cache', sourceMap: false });
    try {
      await installFakeMdxCompiler(root, `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`);
      await writeFile(mdxSource, `import { sx } from '@cssxio/cssx';\n# component`);
      const disabledModules = await scanProjectCssxSourceModules(root, disabledOptions);
      expect(disabledModules).toHaveLength(1);
      await expect(readdir(join(root, '.disabled-cssx-cache'))).rejects.toMatchObject({ code: 'ENOENT' });

      const first = await scanProjectCssxSourceModules(root, options);
      expect(first).toHaveLength(1);
      releaseProjectScan(root, options);
      await scanProjectCssxSourceModules(root, options);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 1, transformedFiles: 0 });

      await writeFile(compilerEntry, `${await readFile(compilerEntry, 'utf8')}\n// extension revision`);
      const changedExtension = await scanProjectCssxSourceModules(root, options);
      expect(changedExtension).toEqual(first);
      expect(getProjectScanCacheMetrics(root, options)).toEqual({ files: 1, cacheHits: 0, transformedFiles: 1 });
    } finally {
      releaseProjectScan(root, disabledOptions);
      releaseProjectScan(root, options);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps project and module identity stable when a transform uses a symlinked workspace path', async () => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'cssx-project-scan-symlink-'));
    const root = join(temporaryRoot, 'project');
    const alias = join(temporaryRoot, 'workspace-link');
    const source = join(root, 'src', 'component.tsx');
    const aliasSource = join(alias, 'src', 'component.tsx');
    const options = { mode: 'development' as const, naming: 'source' as const, stableClassNames: true };
    const initialSource = `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`;
    const updatedSource = `import { sx } from '@cssxio/cssx'; export const className = sx('p-8');`;
    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await writeFile(source, initialSource);
      await symlink(root, alias, 'dir');
      await scanProjectCssxSourceModules(root, options);
      const transformed = await transformCssxModule(updatedSource, aliasSource, {
        ...options,
        stableClassNameFileName: 'src/component.tsx',
      });

      await writeFile(source, updatedSource);
      await expect(updateProjectScanModule(alias, aliasSource, options, transformed, updatedSource)).resolves.toBe(
        true,
      );

      const cached = getCachedProjectScanSourceModules(root, options);
      expect(cached).toHaveLength(1);
      expect(cached?.[0]?.id).toBe(canonicalPathSync(source));
      expect(cached?.[0]?.candidates).toHaveProperty('p-8');
      expect(cached?.[0]?.candidates).not.toHaveProperty('p-4');
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });

  it('bounds retained snapshots for projects that are no longer active', async () => {
    const roots = await Promise.all(
      Array.from({ length: 9 }, () => mkdtemp(join(tmpdir(), 'cssx-project-cache-bound-'))),
    );
    const options = { sourceMap: false, preflight: false };
    try {
      for (const root of roots) {
        getProjectScanClassNameAllocator(root, options);
      }

      expect(getCachedProjectScanSourceModules(roots[0]!, options)).toBeUndefined();
      expect(getCachedProjectScanSourceModules(roots.at(-1)!, options)).toEqual([]);
    } finally {
      await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
    }
  });

  it('keeps active project snapshots while pruning inactive configurations', async () => {
    const activeRoot = await mkdtemp(join(tmpdir(), 'cssx-project-cache-active-'));
    const inactiveRoots = await Promise.all(
      Array.from({ length: 9 }, () => mkdtemp(join(tmpdir(), 'cssx-project-cache-inactive-'))),
    );
    const options = { sourceMap: false, preflight: false };
    try {
      retainProjectScan(activeRoot, options);
      await scanProjectCssxSourceModules(activeRoot, options);
      for (const root of inactiveRoots) {
        getProjectScanClassNameAllocator(root, options);
      }

      expect(getCachedProjectScanSourceModules(activeRoot, options)).toEqual([]);
    } finally {
      releaseProjectScan(activeRoot, options);
      await rm(activeRoot, { recursive: true, force: true });
      await Promise.all(inactiveRoots.map((root) => rm(root, { recursive: true, force: true })));
    }
  });

  it('measures 30 warm cached edits across 400 sources while excluding generated bundles', async () => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'cssx-project-scan-benchmark-'));
    const root = join(temporaryRoot, 'app');
    const sharedRoot = join(temporaryRoot, 'shared');
    const changedFile = join(sharedRoot, 'Quiz.tsx');
    const developmentOptions = developmentPluginOptions({
      sourceRoots: [relative(root, sharedRoot)],
      sourceMap: false,
      preflight: false,
    });
    const sourceFor = (utility: string) =>
      `import { sx } from '@cssxio/cssx'; export const className = sx('${utility}');`;
    const peakMemory = { heapUsedBytes: 0, rssBytes: 0 };
    const sampleMemory = () => {
      const memory = process.memoryUsage();
      peakMemory.heapUsedBytes = Math.max(peakMemory.heapUsedBytes, memory.heapUsed);
      peakMemory.rssBytes = Math.max(peakMemory.rssBytes, memory.rss);
    };
    sampleMemory();
    const memoryMonitor = setInterval(sampleMemory, 10);

    try {
      await mkdir(join(root, 'src'), { recursive: true });
      await mkdir(sharedRoot, { recursive: true });
      const sourceFiles = Array.from({ length: 399 }, (_, index) =>
        writeFile(join(root, 'src', `component-${index}.tsx`), sourceFor('p-4 bg-slate-100')),
      );
      await Promise.all(sourceFiles);
      await writeFile(changedFile, sourceFor('p-4 bg-slate-100'));
      await mkdir(join(root, '.open-next'), { recursive: true });
      const generatedBundle = `import { sx } from '@cssxio/cssx';\n${'export const className = sx("p-1");\n'.repeat(300_000)}`;
      await writeFile(join(root, '.open-next', 'handler.mjs'), generatedBundle);

      const initialStarted = performance.now();
      const initial = await scanProjectCssxSourceModules(root, developmentOptions);
      const initialElapsed = performance.now() - initialStarted;
      sampleMemory();
      expect(initial).toHaveLength(400);
      const samples: number[] = [];
      for (let edit = 0; edit < 30; edit++) {
        const utility = edit % 2 === 0 ? 'px-8 py-3' : 'p-4 bg-slate-100';
        const source = sourceFor(utility);
        const started = performance.now();
        await writeFile(changedFile, source);
        const transformed = await transformCssxModule(
          source,
          changedFile,
          {
            ...developmentOptions,
            stableClassNameFileName: relative(root, changedFile).replaceAll('\\', '/'),
          },
          undefined,
          { compileCss: false },
        );
        await updateProjectScanModule(root, changedFile, developmentOptions, transformed, source);
        const modules = getCachedProjectScanSourceModules(root, developmentOptions);
        const stylesheet = await compileCssxStylesheet(
          modules ?? [],
          undefined,
          undefined,
          false,
          undefined,
          false,
          root,
          true,
        );
        const elapsed = performance.now() - started;
        samples.push(elapsed);
        sampleMemory();
        expect(stylesheet.css).toContain(utility.startsWith('px-') ? 'padding-left:' : 'padding:');
      }
      samples.sort((left, right) => left - right);
      const memory = process.memoryUsage();
      const median = (samples[14]! + samples[15]!) / 2;
      const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
      const max = samples.at(-1)!;
      releaseProjectScan(root, developmentOptions);
      const persistentRestartStarted = performance.now();
      const persistentRestart = await scanProjectCssxSourceModules(root, developmentOptions);
      const persistentRestartElapsed = performance.now() - persistentRestartStarted;
      const persistentRestartMetrics = getProjectScanCacheMetrics(root, developmentOptions)!;
      expect(persistentRestart).toHaveLength(400);
      expect(persistentRestartMetrics).toEqual({ files: 400, cacheHits: 400, transformedFiles: 0 });
      console.info(
        `CSSX 400-module benchmark: initial scan ${initialElapsed.toFixed(1)} ms; warm cached edit median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${max.toFixed(1)} ms; persistent restart ${persistentRestartElapsed.toFixed(1)} ms with ${persistentRestartMetrics.cacheHits} cache hits and ${persistentRestartMetrics.transformedFiles} transforms; peak heap ${(peakMemory.heapUsedBytes / 1048576).toFixed(1)} MB, peak RSS ${(peakMemory.rssBytes / 1048576).toFixed(1)} MB.`,
      );
      console.info(
        `CSSX_BENCHMARK_RESULT:${JSON.stringify({
          workload: {
            sourceModules: 400,
            warmEdits: samples.length,
            generatedBundleBytes: Buffer.byteLength(generatedBundle),
          },
          initialScanMs: initialElapsed,
          medianMs: median,
          p95Ms: p95,
          maxMs: max,
          persistentRestartMs: persistentRestartElapsed,
          persistentRestartMetrics,
          samplesMs: samples,
          peakMemory,
          finalMemory: { heapUsedBytes: memory.heapUsed, rssBytes: memory.rss },
        })}`,
      );
    } finally {
      clearInterval(memoryMonitor);
      releaseProjectScan(root, developmentOptions);
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }, 30_000);

  it('compiles MDX source that imports CSSX before scanning its styles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-mdx-'));
    try {
      await installFakeMdxCompiler(
        root,
        `import { sx } from '@cssxio/cssx'; export default function MDXContent() { return <div className={sx('p-4')}>Styled</div>; }`,
      );
      await writeFile(
        join(root, 'content.mdx'),
        "import { sx } from '@cssxio/cssx';\n\n<div className={sx('p-4')}>Styled</div>",
      );

      const modules = await scanProjectCssxSourceModules(root, { naming: 'source' });

      expect(modules).toHaveLength(1);
      expect(modules[0]?.candidates).toHaveProperty('p-4');
      expect(Object.keys(modules[0]?.composites ?? {})).toHaveLength(1);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps a singleton MDX utility as its production atom class when stable naming is disabled', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-mdx-serial-'));
    try {
      await installFakeMdxCompiler(
        root,
        `import { sx } from '@cssxio/cssx'; export default function MDXContent() { return <div className={sx('p-4')}>Styled</div>; }`,
      );
      await writeFile(
        join(root, 'content.md'),
        "import { sx } from '@cssxio/cssx';\n\n<div className={sx('p-4')}>Styled</div>",
      );

      const modules = await scanProjectCssxSourceModules(root, {
        sourceMap: false,
        preflight: false,
        buildId: 'project-build',
      });

      expect(modules).toHaveLength(1);
      expect(modules[0]?.candidates).toHaveProperty('p-4');
      expect(modules[0]?.candidates['p-4']).toBe('s0x-bproject-build');
      expect(modules[0]?.composites).toEqual({});
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
