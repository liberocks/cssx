import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

import { loadCssxPackageStyleModules } from './package-styles';

const temporaryDirectories: string[] = [];
const signature = 'a'.repeat(64);

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

it('loads package styles in declared dependency order without evaluating package JavaScript', async () => {
  const root = await createProject();
  const importedMarker = join(root, 'package-was-imported');
  await createPackage(root, 'tokens', {
    namespace: 'tokens-',
    styles: ['styles.css'],
    css: '.tokens-color{color:var(--color-brand);}',
    tokens: { '--color-brand': 'blue' },
    classes: { 'tokens-color': signature },
  });
  await createPackage(root, 'ui', {
    namespace: 'ui-',
    styleDependencies: ['@fixture/tokens'],
    styles: ['styles.css'],
    css: '.ui-button{color:var(--color-brand);}',
    classes: { 'ui-button': 'b'.repeat(64) },
    recipes: { button: ['ui-button'] },
    javascript: `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(importedMarker)}, 'executed');`,
  });

  const modules = await loadCssxPackageStyleModules(root, ['@fixture/ui']);

  expect(modules.map((module) => module.id)).toEqual([
    'package:000000:@fixture/tokens@1.0.0',
    'package:000001:@fixture/ui@1.0.0',
  ]);
  expect(modules.map((module) => module.precompiledCss)).toEqual([
    '.tokens-color{color:var(--color-brand);}',
    '.ui-button{color:var(--color-brand);}',
  ]);
  await expect(importMarkerExists(importedMarker)).resolves.toBe(false);
});

it('deduplicates identical CSS artifacts and accepts matching token defaults', async () => {
  const root = await createProject();
  const sharedCss = '.tokens-color{color:var(--color-brand);}';
  await createPackage(root, 'tokens', {
    namespace: 'tokens-',
    styles: ['styles.css'],
    css: sharedCss,
    tokens: { '--color-brand': 'blue' },
    classes: { 'tokens-color': signature },
  });
  await createPackage(root, 'ui', {
    namespace: 'ui-',
    styleDependencies: ['@fixture/tokens'],
    styles: ['styles.css', 'styles-copy.css'],
    css: sharedCss,
    classes: {},
  });

  const modules = await loadCssxPackageStyleModules(root, ['@fixture/ui']);

  expect(modules[0]?.precompiledCss).toBe(sharedCss);
  expect(modules[1]?.precompiledCss).toBeUndefined();
});

it('diagnoses conflicting shared tokens, namespace reuse, and generated class collisions', async () => {
  const tokenRoot = await createProject();
  await createPackage(tokenRoot, 'one', {
    namespace: 'shared-',
    styles: ['styles.css'],
    css: '.shared-one{color:red;}',
    tokens: { '--color-brand': 'red' },
    classes: { 'shared-one': signature },
  });
  await createPackage(tokenRoot, 'two', {
    namespace: 'other-',
    styles: ['styles.css'],
    css: '.other-two{color:blue;}',
    tokens: { '--color-brand': 'blue' },
    classes: { 'other-two': 'b'.repeat(64) },
  });
  await expect(loadCssxPackageStyleModules(tokenRoot, ['@fixture/one', '@fixture/two'])).rejects.toThrow(
    'conflicting token "--color-brand"',
  );

  const namespaceRoot = await createProject();
  await createPackage(namespaceRoot, 'one', {
    namespace: 'shared-',
    styles: ['styles.css'],
    css: '.shared-one{color:red;}',
    classes: { 'shared-one': signature },
  });
  await createPackage(namespaceRoot, 'two', {
    namespace: 'shared-',
    styles: ['styles.css'],
    css: '.shared-two{color:blue;}',
    classes: { 'shared-two': 'b'.repeat(64) },
  });
  await expect(loadCssxPackageStyleModules(namespaceRoot, ['@fixture/one', '@fixture/two'])).rejects.toThrow(
    'same class namespace',
  );

  const collisionRoot = await createProject();
  await createPackage(collisionRoot, 'one', {
    namespace: 'shared-',
    styles: ['styles.css'],
    css: '.shared-one{color:red;}',
    classes: { 'shared-one': signature },
  });
  await createPackage(collisionRoot, 'two', {
    namespace: 'shared-',
    styles: ['styles.css'],
    css: '.shared-one{color:blue;}',
    classes: { 'shared-one': 'b'.repeat(64) },
  });
  await expect(loadCssxPackageStyleModules(collisionRoot, ['@fixture/one', '@fixture/two'])).rejects.toThrow(
    'generated class collision for ".shared-one"',
  );
});

it('rejects unsupported manifest formats, stale identity, and missing style dependencies', async () => {
  const unsupportedRoot = await createProject();
  await createPackage(unsupportedRoot, 'ui', { formatVersion: 2 });
  await expect(loadCssxPackageStyleModules(unsupportedRoot, ['@fixture/ui'])).rejects.toThrow('unsupported format 2');

  const staleRoot = await createProject();
  await createPackage(staleRoot, 'ui', { manifestVersion: '2.0.0' });
  await expect(loadCssxPackageStyleModules(staleRoot, ['@fixture/ui'])).rejects.toThrow('does not match package.json');

  const missingRoot = await createProject();
  await createPackage(missingRoot, 'ui', { styleDependencies: ['@fixture/missing'] });
  await expect(loadCssxPackageStyleModules(missingRoot, ['@fixture/ui'])).rejects.toThrow(
    'package "@fixture/missing" was not found',
  );
});

it('diagnoses two installed versions of one declared style dependency', async () => {
  const root = await createProject();
  await createPackage(root, 'tokens');
  await createPackage(root, 'ui', { styleDependencies: ['@fixture/tokens'] });
  await createPackage(join(root, 'node_modules', '@fixture', 'ui'), 'tokens', { packageVersion: '2.0.0' });

  await expect(loadCssxPackageStyleModules(root, ['@fixture/tokens', '@fixture/ui'])).rejects.toThrow(
    'package version skew for "@fixture/tokens"',
  );
});

it('rejects recipe classes omitted from the artifact class map and package path escapes', async () => {
  const root = await createProject();
  await createPackage(root, 'ui', { recipes: { button: ['ui-missing'] } });
  await expect(loadCssxPackageStyleModules(root, ['@fixture/ui'])).rejects.toThrow('undeclared generated class');

  const escapeRoot = await createProject();
  await createPackage(escapeRoot, 'ui', { manifestPath: '../outside.json' });
  await expect(loadCssxPackageStyleModules(escapeRoot, ['@fixture/ui'])).rejects.toThrow('escapes the package root');
});

it('rejects package style dependency cycles', async () => {
  const root = await createProject();
  await createPackage(root, 'one', { styleDependencies: ['@fixture/two'] });
  await createPackage(root, 'two', { styleDependencies: ['@fixture/one'] });

  await expect(loadCssxPackageStyleModules(root, ['@fixture/one'])).rejects.toThrow('style dependency cycle');
});

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cssx-package-styles-'));
  temporaryDirectories.push(root);
  await mkdir(join(root, 'node_modules'), { recursive: true });
  return root;
}

async function createPackage(
  root: string,
  shortName: string,
  overrides: {
    readonly namespace?: string;
    readonly styleDependencies?: readonly string[];
    readonly styles?: readonly string[];
    readonly css?: string;
    readonly tokens?: Readonly<Record<string, string>>;
    readonly classes?: Readonly<Record<string, string>>;
    readonly recipes?: Readonly<Record<string, readonly string[]>>;
    readonly formatVersion?: number;
    readonly manifestVersion?: string;
    readonly manifestPath?: string;
    readonly javascript?: string;
    readonly packageVersion?: string;
  } = {},
): Promise<void> {
  const packageName = `@fixture/${shortName}`;
  const packageRoot = join(root, 'node_modules', '@fixture', shortName);
  await mkdir(packageRoot, { recursive: true });
  await writeFile(
    join(packageRoot, 'package.json'),
    `${JSON.stringify(
      {
        name: packageName,
        version: overrides.packageVersion ?? '1.0.0',
        type: 'module',
        ...(overrides.javascript === undefined ? {} : { exports: { '.': './index.js' } }),
        cssx: { manifest: overrides.manifestPath ?? 'cssx.styles.json' },
      },
      null,
      2,
    )}\n`,
  );
  if (overrides.javascript !== undefined) {
    await writeFile(join(packageRoot, 'index.js'), overrides.javascript);
  }
  const defaultClassName = `${shortName}-class`;
  const classMap = overrides.classes ?? { [defaultClassName]: signature };
  const css = overrides.css ?? `.${defaultClassName}{display:block;}`;
  const manifest = {
    formatVersion: overrides.formatVersion ?? 1,
    package: { name: packageName, version: overrides.manifestVersion ?? overrides.packageVersion ?? '1.0.0' },
    namespace: overrides.namespace ?? `${shortName}-`,
    tokens: overrides.tokens ?? {},
    styleDependencies: overrides.styleDependencies ?? [],
    classes: classMap,
    recipes: overrides.recipes ?? {},
    styles: overrides.styles ?? ['styles.css'],
  };
  const manifestPath = overrides.manifestPath?.startsWith('../')
    ? join(packageRoot, overrides.manifestPath)
    : join(packageRoot, overrides.manifestPath ?? 'cssx.styles.json');
  if (!overrides.manifestPath?.startsWith('../')) {
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  for (const stylePath of overrides.styles ?? ['styles.css']) {
    const styleFile = join(packageRoot, stylePath);
    await mkdir(dirname(styleFile), { recursive: true });
    await writeFile(styleFile, css);
  }
}

async function importMarkerExists(fileName: string): Promise<boolean> {
  try {
    await import('node:fs/promises').then(({ access }) => access(fileName));
    return true;
  } catch {
    return false;
  }
}
