import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';

import { includeCssxPackageStyleModules, loadCssxPackageStyleModules } from './package-styles';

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

it('returns no package modules when disabled and refreshes prior package records when enabled', async () => {
  const root = await createProject();
  const sourceModule = { id: '/app/src/main.tsx', candidates: {} };
  const stalePackageModule = { id: 'package:old:@fixture/old@1.0.0', candidates: {} };
  await createPackage(root, 'ui');

  await expect(loadCssxPackageStyleModules(root)).resolves.toEqual([]);
  await expect(includeCssxPackageStyleModules(root, [], [sourceModule, stalePackageModule])).resolves.toEqual([
    sourceModule,
    stalePackageModule,
  ]);
  const included = await includeCssxPackageStyleModules(root, ['@fixture/ui'], [sourceModule, stalePackageModule]);

  expect(included.map((module) => module.id)).toEqual(['/app/src/main.tsx', 'package:000000:@fixture/ui@1.0.0']);
});

it('reuses an already visited package when its resolved version is unchanged', async () => {
  const root = await createProject();
  await createPackage(root, 'ui');

  const modules = await loadCssxPackageStyleModules(root, ['@fixture/ui', '@fixture/ui']);

  expect(modules).toHaveLength(1);
  expect(modules[0]?.id).toBe('package:000000:@fixture/ui@1.0.0');
});

it('rejects malformed package names, manifests, and artifact declarations', async () => {
  const cases: Array<{
    readonly name: string;
    readonly overrides?: Parameters<typeof createPackage>[2];
    readonly packageName?: string;
    readonly error: string;
  }> = [
    { name: 'invalid package name', packageName: '../ui', error: 'is not a package name' },
    {
      name: 'invalid package JSON identity',
      overrides: { packageJsonOverrides: { name: 42 } },
      error: 'package.json must declare string "name" and "version"',
    },
    {
      name: 'resolved package name mismatch',
      overrides: { packageJsonOverrides: { name: '@fixture/other' } },
      error: 'resolved to package "@fixture/other"',
    },
    {
      name: 'missing manifest pointer',
      overrides: { packageJsonOverrides: { cssx: null } },
      error: 'must declare "cssx.manifest"',
    },
    {
      name: 'absolute manifest path',
      overrides: { manifestPath: '/outside.json' },
      error: 'must use a non-empty package-relative path',
    },
    { name: 'non-object JSON manifest', overrides: { manifestContents: 'null' }, error: 'must be a JSON object' },
    {
      name: 'invalid manifest identity',
      overrides: { manifestOverrides: { package: { name: '@fixture/other', version: '1.0.0' } } },
      error: 'has invalid package identity',
    },
    {
      name: 'invalid namespace',
      overrides: { manifestOverrides: { namespace: 'Uppercase-' } },
      error: 'must declare a lowercase namespace ending in "-"',
    },
    {
      name: 'invalid style dependency array',
      overrides: { manifestOverrides: { styleDependencies: '@fixture/tokens' } },
      error: '"styleDependencies" in "@fixture/ui" must be an array',
    },
    {
      name: 'invalid style dependency package name',
      overrides: { manifestOverrides: { styleDependencies: ['bad/name/extra'] } },
      error: 'has an invalid style dependency name',
    },
    {
      name: 'empty style list',
      overrides: { manifestOverrides: { styles: [] } },
      error: 'must declare at least one style file',
    },
    {
      name: 'invalid style file extension',
      overrides: { manifestOverrides: { styles: ['theme.scss'] } },
      error: 'must use the .css extension',
    },
    {
      name: 'invalid token record',
      overrides: { manifestOverrides: { tokens: null } },
      error: '"tokens" in "@fixture/ui" must be an object',
    },
    {
      name: 'invalid token entry',
      overrides: { manifestOverrides: { tokens: { color: 'red' } } },
      error: 'invalid token entry "color"',
    },
    {
      name: 'invalid generated class signature',
      overrides: { manifestOverrides: { classes: { 'ui-class': 'not-a-sha256' } } },
      error: 'must use namespace "ui-" and have a SHA-256 signature',
    },
    {
      name: 'invalid recipes object',
      overrides: { manifestOverrides: { recipes: null } },
      error: 'must declare a recipes object',
    },
    {
      name: 'invalid recipe entry name and shape',
      overrides: { manifestOverrides: { recipes: { 'not valid': 'ui-class' } } },
      error: 'has an invalid recipe entry',
    },
    {
      name: 'invalid recipe class array',
      overrides: { manifestOverrides: { recipes: { button: [''] } } },
      error: 'recipe "button" classes" in "@fixture/ui" must be an array of non-empty strings',
    },
    {
      name: 'missing manifest class selector',
      overrides: { manifestOverrides: { classes: { 'ui-missing': 'a'.repeat(64) } } },
      error: 'manifest class ".ui-missing" is missing from the styles',
    },
    {
      name: 'lexically escaping style path',
      overrides: { manifestOverrides: { styles: ['../outside.css'] } },
      error: 'escapes the package root',
    },
  ];

  for (const testCase of cases) {
    const root = await createProject();
    await createPackage(root, 'ui', testCase.overrides);
    await expect(
      loadCssxPackageStyleModules(root, [testCase.packageName ?? '@fixture/ui']),
      testCase.name,
    ).rejects.toThrow(testCase.error);
  }
});

it('rejects malformed and oversized JSON, oversized CSS, and symlinks outside package roots', async () => {
  const invalidJsonRoot = await createProject();
  await createPackage(invalidJsonRoot, 'ui', { manifestContents: '{invalid json' });
  await expect(loadCssxPackageStyleModules(invalidJsonRoot, ['@fixture/ui'])).rejects.toThrow('is not valid JSON');

  const oversizedJsonRoot = await createProject();
  await createPackage(oversizedJsonRoot, 'ui', { manifestContents: ' '.repeat(1_048_577) });
  await expect(loadCssxPackageStyleModules(oversizedJsonRoot, ['@fixture/ui'])).rejects.toThrow(
    'exceeds the 1 MiB manifest limit',
  );

  const oversizedCssRoot = await createProject();
  await createPackage(oversizedCssRoot, 'ui', { styleContents: Buffer.alloc(16_777_217, 65) });
  await expect(loadCssxPackageStyleModules(oversizedCssRoot, ['@fixture/ui'])).rejects.toThrow(
    'exceeds the 16 MiB style file limit',
  );

  const outsideManifestRoot = await createProject();
  const outsideManifest = join(outsideManifestRoot, 'outside.json');
  await writeFile(outsideManifest, '{}');
  await createPackage(outsideManifestRoot, 'ui', { manifestSymlinkTarget: outsideManifest });
  await expect(loadCssxPackageStyleModules(outsideManifestRoot, ['@fixture/ui'])).rejects.toThrow(
    'CSSX manifest for "@fixture/ui" resolves outside the package root',
  );

  const outsideCssRoot = await createProject();
  const outsideCss = join(outsideCssRoot, 'outside.css');
  await writeFile(outsideCss, '.ui-class{color:red;}');
  await createPackage(outsideCssRoot, 'ui', { styleSymlinkTarget: outsideCss });
  await expect(loadCssxPackageStyleModules(outsideCssRoot, ['@fixture/ui'])).rejects.toThrow(
    'CSSX style file "styles.css" in "@fixture/ui" resolves outside the package root',
  );
});

it('propagates unexpected package resolution errors instead of treating them as missing dependencies', async () => {
  const root = await createProject();
  const name = 'a'.repeat(300);

  await expect(loadCssxPackageStyleModules(root, [name])).rejects.toMatchObject({ code: 'ENAMETOOLONG' });
});

it('omits empty CSS artifacts from the returned module metadata', async () => {
  const root = await createProject();
  await createPackage(root, 'ui', { cssContents: '  \n\t', classes: {} });

  const modules = await loadCssxPackageStyleModules(root, ['@fixture/ui']);

  expect(modules[0]?.precompiledCss).toBeUndefined();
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
    readonly packageJsonOverrides?: Readonly<Record<string, unknown>>;
    readonly manifestOverrides?: Readonly<Record<string, unknown>>;
    readonly manifestContents?: string;
    readonly styleContents?: string | Buffer;
    readonly cssContents?: string;
    readonly styleSymlinkTarget?: string;
    readonly manifestSymlinkTarget?: string;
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
        ...overrides.packageJsonOverrides,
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
    ...overrides.manifestOverrides,
  };
  const manifestPath = overrides.manifestPath?.startsWith('../')
    ? join(packageRoot, overrides.manifestPath)
    : join(packageRoot, overrides.manifestPath ?? 'cssx.styles.json');
  if (overrides.manifestSymlinkTarget) {
    await symlink(overrides.manifestSymlinkTarget, manifestPath);
  } else if (!overrides.manifestPath?.startsWith('../') && !overrides.manifestPath?.startsWith('/')) {
    await writeFile(manifestPath, overrides.manifestContents ?? `${JSON.stringify(manifest, null, 2)}\n`);
  }
  for (const stylePath of overrides.styles ?? ['styles.css']) {
    const styleFile = join(packageRoot, stylePath);
    await mkdir(dirname(styleFile), { recursive: true });
    if (overrides.styleSymlinkTarget && stylePath === 'styles.css') {
      await symlink(overrides.styleSymlinkTarget, styleFile);
    } else {
      await writeFile(styleFile, overrides.styleContents ?? overrides.cssContents ?? css);
    }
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
