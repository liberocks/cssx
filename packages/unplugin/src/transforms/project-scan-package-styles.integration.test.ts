import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

import { compileCssxStylesheet } from '../native/stylesheet';
import { releaseProjectScan, scanProjectCssxSourceModules } from './project-scan';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

it('scans linked source packages with the consumer theme and one shared recipe allocator', async () => {
  const root = await createProject();
  const workspacePackages = join(root, '..', 'workspace-packages');
  const tokenSource = join(workspacePackages, 'tokens', 'src');
  const uiSource = join(workspacePackages, 'ui', 'src');
  await Promise.all([mkdir(tokenSource, { recursive: true }), mkdir(uiSource, { recursive: true })]);
  await writeFile(
    join(tokenSource, 'index.tsx'),
    `import { sx } from '@cssxio/cssx'; export const brand = sx('bg-brand');`,
  );
  await writeFile(
    join(uiSource, 'index.tsx'),
    `import { variants } from '@cssxio/cssx';
export const button = variants({ base: 'rounded-md', variants: { size: { sm: 'px-2 py-1', lg: 'px-4 py-2' } } });`,
  );
  await writeFile(
    join(root, 'src', 'app.tsx'),
    `import { sx } from '@cssxio/cssx';
import { brand } from '@fixture/tokens';
import { button } from '@fixture/ui';
export const appClass = sx('m-4');
export const view = () => [brand, button({ size: 'sm' }), appClass];`,
  );

  const options = {
    mode: 'production' as const,
    stableClassNames: true,
    sourceRoots: [tokenSource, uiSource],
    theme: '@theme reference { --color-brand: #789abc; }',
    preflight: false,
    sourceMap: false,
  };
  const serverModules = await scanProjectCssxSourceModules(root, options);
  const serverStylesheet = await compileCssxStylesheet(
    serverModules,
    options.theme,
    undefined,
    false,
    undefined,
    false,
  );
  releaseProjectScan(root, options);
  let clientStylesheet: Awaited<ReturnType<typeof compileCssxStylesheet>>;
  try {
    const clientModules = await scanProjectCssxSourceModules(root, options);
    expect(clientModules.map(({ id, composites, atomicClasses }) => [id, composites, atomicClasses])).toEqual(
      serverModules.map(({ id, composites, atomicClasses }) => [id, composites, atomicClasses]),
    );
    clientStylesheet = await compileCssxStylesheet(clientModules, options.theme, undefined, false, undefined, false);
  } finally {
    releaseProjectScan(root, options);
  }

  expect(serverModules.some((module) => module.id.endsWith('/src/app.tsx'))).toBe(true);
  expect(serverModules.some((module) => module.id.endsWith('/tokens/src/index.tsx'))).toBe(true);
  expect(serverModules.some((module) => module.id.endsWith('/ui/src/index.tsx'))).toBe(true);
  expect(serverModules.flatMap((module) => Object.keys(module.candidates))).toEqual(
    expect.arrayContaining(['bg-brand', 'rounded-md', 'px-2', 'py-1', 'px-4', 'py-2', 'm-4']),
  );
  expect(serverStylesheet.css).toContain('--color-brand:#789abc');
  expect(serverStylesheet.css).toContain('background-color:var(--color-brand)');
  expect(serverStylesheet.css).toContain('border-radius:');
  expect(serverStylesheet.css).toContain('padding-left:');
  expect(clientStylesheet.css).toBe(serverStylesheet.css);
});

it('combines app source and two published package artifacts in the shared compiler scan', async () => {
  const root = await createProject();
  await writeFile(
    join(root, 'src', 'app.tsx'),
    `import { sx } from '@cssxio/cssx';
import { Button } from '@fixture/ui';
export const appClass = sx('p-4');
export const lazyRoute = () => import('./lazy-route.js');
export { Button };`,
  );
  await writeFile(
    join(root, 'src', 'lazy-route.js'),
    `import { sx } from '@cssxio/cssx'; export const routeClass = sx('m-8');`,
  );
  await writePackage(root, 'tokens', {
    namespace: 'tokens-',
    css: '.tokens-brand{color:var(--color-brand);}',
    tokens: { '--color-brand': '#234567' },
    classes: { 'tokens-brand': 'a'.repeat(64) },
  });
  await writePackage(root, 'ui', {
    namespace: 'ui-',
    css: '.ui-button{background-color:var(--color-brand);}',
    dependencies: ['@fixture/tokens'],
    tokens: { '--color-brand': '#234567' },
    classes: { 'ui-button': 'b'.repeat(64) },
    recipes: { button: ['ui-button'] },
  });

  const modules = await scanProjectCssxSourceModules(root, {
    mode: 'production',
    packageStyles: ['@fixture/ui'],
    preflight: false,
    sourceMap: false,
  });
  const stylesheet = await compileCssxStylesheet(
    modules,
    '@theme reference { --color-brand: #789abc; }',
    undefined,
    false,
    undefined,
    false,
  );

  expect(modules.some((module) => module.id.endsWith('/src/app.tsx'))).toBe(true);
  expect(modules.filter((module) => module.id.startsWith('package:')).map((module) => module.precompiledCss)).toEqual([
    '.tokens-brand{color:var(--color-brand);}',
    '.ui-button{background-color:var(--color-brand);}',
  ]);
  expect(stylesheet.css).toContain('.tokens-brand{color:var(--color-brand);}');
  expect(stylesheet.css).toContain('.ui-button{background-color:var(--color-brand);}');
  expect(stylesheet.css).toContain('--color-brand:#789abc');
  expect(stylesheet.css).toContain('padding:');
  expect(stylesheet.css).toContain('margin:');

  const clientModules = await scanProjectCssxSourceModules(root, {
    mode: 'production',
    packageStyles: ['@fixture/ui'],
    preflight: false,
    sourceMap: false,
  });
  const clientStylesheet = await compileCssxStylesheet(
    clientModules,
    '@theme reference { --color-brand: #789abc; }',
    undefined,
    false,
    undefined,
    false,
  );
  expect(clientStylesheet.css).toBe(stylesheet.css);
});

it('fails the adapter scan with package identity and theme contract diagnostics', async () => {
  const root = await createProject();
  await writeFile(join(root, 'src', 'app.tsx'), "import { sx } from '@cssxio/cssx'; sx('p-4');");
  await writePackage(root, 'tokens', {
    namespace: 'tokens-',
    css: '.tokens-brand{color:red;}',
    tokens: { '--color-brand': 'red' },
    classes: { 'tokens-brand': 'a'.repeat(64) },
  });
  await writePackage(root, 'ui', {
    namespace: 'ui-',
    css: '.ui-button{color:blue;}',
    dependencies: ['@fixture/tokens'],
    tokens: { '--color-brand': 'blue' },
    classes: { 'ui-button': 'b'.repeat(64) },
  });

  await expect(
    scanProjectCssxSourceModules(root, { packageStyles: ['@fixture/ui'], preflight: false }),
  ).rejects.toThrow('conflicting token "--color-brand"');
});

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cssx-project-package-styles-'));
  temporaryDirectories.push(root);
  await mkdir(join(root, 'src'), { recursive: true });
  await mkdir(join(root, 'node_modules'), { recursive: true });
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fixture-app', version: '1.0.0' }));
  return root;
}

async function writePackage(
  root: string,
  shortName: string,
  options: {
    readonly namespace: string;
    readonly css: string;
    readonly dependencies?: readonly string[];
    readonly tokens: Readonly<Record<string, string>>;
    readonly classes: Readonly<Record<string, string>>;
    readonly recipes?: Readonly<Record<string, readonly string[]>>;
  },
): Promise<void> {
  const name = `@fixture/${shortName}`;
  const packageRoot = join(root, 'node_modules', '@fixture', shortName);
  await mkdir(packageRoot, { recursive: true });
  await writeFile(
    join(packageRoot, 'package.json'),
    JSON.stringify({
      name,
      version: '1.0.0',
      dependencies: Object.fromEntries((options.dependencies ?? []).map((dependency) => [dependency, '1.0.0'])),
      cssx: { manifest: 'cssx.styles.json' },
    }),
  );
  await writeFile(join(packageRoot, 'styles.css'), options.css);
  await writeFile(
    join(packageRoot, 'cssx.styles.json'),
    JSON.stringify({
      formatVersion: 1,
      package: { name, version: '1.0.0' },
      namespace: options.namespace,
      tokens: options.tokens,
      styleDependencies: options.dependencies ?? [],
      classes: options.classes,
      recipes: options.recipes ?? {},
      styles: ['styles.css'],
    }),
  );
}
