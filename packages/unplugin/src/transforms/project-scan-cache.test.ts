import { createClassNameAllocator, snapshotClassNameAllocator } from '@cssxio/compiler';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sourceSignature } from '../core/source-signature';
import {
  createProjectScanCacheContext,
  PROJECT_SCAN_CACHE_FORMAT_VERSION,
  hashJson,
  mdxExtensionErrorCode,
  readProjectScanCache,
  resolvePackageVersion,
  writeProjectScanCache,
  type ProjectScanCacheContext,
  type ProjectScanCacheEntry,
} from './project-scan-cache';

type JsonRecord = Record<string, unknown>;

let root: string;
const allocator = createClassNameAllocator({ variant: 'random' });
const compilerAbi = snapshotClassNameAllocator(allocator).compilerAbi;
const sourceHash = sourceSignature('source');
const validModule = {
  candidates: { 'p-4': 'p-4' },
  composites: { sx0: ['p-4'] },
  atomicClasses: ['p-4'],
  precompiledCss: '.p-4{padding:1rem}',
  origins: { 'p-4': { line: 1, column: 0 } },
};

describe('project scan persistent cache', () => {
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cssx-project-scan-cache-unit-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('creates a development-only context with stable options and explicit cache controls', async () => {
    await expect(createContext({ mode: 'production' })).resolves.toBeUndefined();

    const first = await createContext({ className: { variant: 'random', suffix: 'x' } });
    const reordered = await createContext({ className: { suffix: 'x', variant: 'random' } });
    const defaults = await createContext();
    expect(first).toBeDefined();
    expect(first?.fingerprint).toBe(reordered?.fingerprint);
    expect(first?.fileName).toContain('node_modules/.cache/cssx/project-scan');

    const disabled = await createContext({ persistentCache: false });
    expect(disabled?.enabled).toBe(false);
    expect(disabled?.fingerprint).toBe(defaults?.fingerprint);

    const manifest = await createContext({ coordination: 'manifest' });
    expect(manifest?.enabled).toBe(false);
    expect(manifest?.fingerprint).toBe(defaults?.fingerprint);

    const customDirectory = await createContext({ cacheDirectory: '.custom-cache' });
    expect(customDirectory?.fileName).toContain('.custom-cache');
    expect(customDirectory?.fingerprint).toBe(defaults?.fingerprint);

    const customAllocator = createClassNameAllocator({ variant: 'random' });
    const custom = await createContext({ classNameAllocator: customAllocator });
    expect(custom?.enabled).toBe(false);

    // This release check runs the whole suite with the JavaScript fallback
    // forced. Set each target explicitly so this test still covers both
    // cache fingerprints regardless of the process-level test environment.
    vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '');
    const nativeTarget = await createContext();
    vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '1');
    const javascriptTarget = await createContext();
    vi.unstubAllEnvs();
    expect(nativeTarget?.fingerprint).not.toBe(javascriptTarget?.fingerprint);
  });

  it('invalidates the fingerprint for theme and MDX extension changes', async () => {
    const missingTheme = await createContext({ themeFile: 'theme.css' });
    await writeFile(join(root, 'theme.css'), '@theme { --color-brand: red; }');
    const presentTheme = await createContext({ themeFile: 'theme.css' });
    expect(missingTheme?.fingerprint).not.toBe(presentTheme?.fingerprint);
    await expect(createContext({ themeFile: '.' })).rejects.toThrow();

    const pluginDirectory = join(root, 'node_modules', 'fixture-plugin');
    await mkdir(pluginDirectory, { recursive: true });
    const pluginPath = join(pluginDirectory, 'index.js');
    await writeFile(pluginPath, 'export default function plugin() { return {}; }');
    const mdxOptions = {
      mdx: {
        remarkPlugins: ['fixture-plugin'],
        rehypePlugins: [['missing-rehype-plugin', {}]],
        recmaPlugins: [],
      },
    };
    const beforePluginEdit = await createContext(mdxOptions, true);
    await writeFile(pluginPath, 'export default function plugin() { return { changed: true }; }');
    const afterPluginEdit = await createContext(mdxOptions, true);
    expect(beforePluginEdit?.fingerprint).not.toBe(afterPluginEdit?.fingerprint);

    const unavailablePlugin = await createContext(
      { mdx: { remarkPlugins: ['not-installed-cssx-cache-plugin', ['also-missing-cssx-plugin', {}]] } },
      true,
    );
    expect(unavailablePlugin).toBeDefined();
    expect(await createContext({}, true)).toBeDefined();
  });

  it('invalidates persistent project-scan cache fingerprints when registered extension data changes', async () => {
    const extension = {
      schemaVersion: 1,
      name: '@acme/cache-extension',
      version: '1.0.0',
      cssxApi: '^1.0.0',
      utilities: [{ name: 'cache-utility', declarations: [{ property: 'display', value: 'block' }] }],
    };
    const first = await createContext({ extensions: [extension] });
    const reordered = await createContext({
      extensions: [
        {
          utilities: extension.utilities,
          cssxApi: extension.cssxApi,
          version: extension.version,
          name: extension.name,
          schemaVersion: extension.schemaVersion,
        },
      ],
    });
    const changed = await createContext({
      extensions: [
        {
          ...extension,
          utilities: [{ name: 'cache-utility', declarations: [{ property: 'display', value: 'grid' }] }],
        },
      ],
    });

    expect(first?.fingerprint).toBe(reordered?.fingerprint);
    expect(first?.fingerprint).not.toBe(changed?.fingerprint);
  });

  it('declines options that cannot be represented safely as JSON', async () => {
    await expect(createContext({ theme: Number.NaN as unknown as string })).resolves.toBeUndefined();
    await expect(
      createContext({ debug: { reportFile: (() => 'not-json') as unknown as string } }),
    ).resolves.toBeUndefined();
    await expect(
      createContext({ sourceRoots: ['src', undefined] as unknown as readonly string[] }),
    ).resolves.toBeUndefined();
    await expect(createContext({ mdx: { development: undefined } })).resolves.toBeDefined();
    await expect(createContext({ extraSetting: undefined })).resolves.toBeDefined();
    await expect(createContext({ mdx: new Date() as never })).resolves.toBeUndefined();
    await expect(createContext({ reusabilityBudget: 1 as never })).resolves.toBeDefined();

    const throwingProxy = new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw new Error('unreadable option');
        },
      },
    );
    await expect(createContext({ mdx: throwingProxy as never })).resolves.toBeUndefined();
  });

  it('round-trips validated metadata, sorts entries, and treats missing files as cache misses', async () => {
    const context = (await createContext())!;
    await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
    const entries = new Map<string, ProjectScanCacheEntry>([
      [join(root, 'z.tsx'), { sourceHash, module: validModule }],
      [join(root, 'a.tsx'), { sourceHash, module: null }],
      [join(root, 'b.tsx'), { sourceHash, module: { candidates: {} } }],
    ]);

    await writeProjectScanCache(context, root, allocator, entries);
    const loaded = await readProjectScanCache(context, root);
    expect([...loaded!.entries.keys()].map((fileName) => fileName.slice(root.length + 1))).toEqual([
      'a.tsx',
      'b.tsx',
      'z.tsx',
    ]);
    expect(loaded?.entries.get(join(root, 'z.tsx'))?.module).toEqual(validModule);
    expect(loaded?.entries.get(join(root, 'a.tsx'))?.module).toBeNull();
  });

  it('accepts cache records from configured external source roots only', async () => {
    const context = (await createContext())!;
    const sharedRoot = `${root}-shared`;
    const externalFile = join(sharedRoot, 'component.tsx');
    const entries = new Map<string, ProjectScanCacheEntry>([[externalFile, { sourceHash, module: validModule }]]);
    try {
      await mkdir(sharedRoot, { recursive: true });
      await writeProjectScanCache(context, root, allocator, entries);
      await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
      const loaded = await readProjectScanCache(context, root, [root, sharedRoot]);
      expect(loaded?.entries.get(externalFile)?.module).toEqual(validModule);
    } finally {
      await rm(sharedRoot, { recursive: true, force: true });
    }
  });

  it('treats oversized, malformed, mismatched, and checksum-invalid snapshots as misses', async () => {
    const context = (await createContext())!;
    await mkdir(dirname(context.fileName), { recursive: true });
    await writeFile(context.fileName, '{');
    await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();

    const baseline = await seedCache(context);
    const invalidSnapshots: Array<(payload: JsonRecord) => void> = [
      (payload) => {
        payload.formatVersion = PROJECT_SCAN_CACHE_FORMAT_VERSION + 1;
      },
      (payload) => {
        payload.fingerprint = 'wrong';
      },
      (payload) => {
        payload.compilerAbi = 'wrong';
      },
      (payload) => {
        payload.compilerVersion = 'wrong';
      },
      (payload) => {
        payload.target = 'wrong';
      },
      (payload) => {
        payload.allocator = { version: 99, compilerAbi };
      },
      (payload) => {
        payload.allocator = { version: 2, compilerAbi: 'wrong' };
      },
      (payload) => {
        payload.entries = {};
      },
      (payload) => {
        payload.checksum = 1;
      },
    ];
    for (const mutate of invalidSnapshots) {
      const payload = structuredClone(baseline);
      mutate(payload);
      await writeRawCache(context, payload, false);
      await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
    }

    const badChecksum = structuredClone(baseline);
    badChecksum.checksum = 'wrong-checksum';
    await writeRawCache(context, badChecksum, false);
    await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();

    for (const invalidRoot of [null, [], 1]) {
      await writeFile(context.fileName, JSON.stringify(invalidRoot));
      await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
    }

    await writeFile(context.fileName, '', { flag: 'w' });
    await truncate(context.fileName, 64 * 1024 * 1024 + 1);
    await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
  });

  it('rejects unsafe paths, row keys, and malformed CSSX metadata', async () => {
    const context = (await createContext())!;
    const baseline = await seedCache(context);
    const invalidRows: Array<(row: JsonRecord) => void> = [
      (row) => {
        row.path = '';
      },
      (row) => {
        row.path = 42;
      },
      (row) => {
        row.path = '../outside.tsx';
      },
      (row) => {
        row.path = '/outside.tsx';
      },
      (row) => {
        row.path = 'nested\\outside.tsx';
      },
      (row) => {
        row.sourceHash = 'bad-digest';
      },
      (row) => {
        row.key = 'wrong-key';
      },
      (row) => {
        row.module = { candidates: [] };
      },
      (row) => {
        row.module = { candidates: { 'p-4': 4 } };
      },
      (row) => {
        row.module = { candidates: {}, composites: [] };
      },
      (row) => {
        row.module = { candidates: {}, composites: { sx0: 'p-4' } };
      },
      (row) => {
        row.module = { candidates: {}, composites: { sx0: [4] } };
      },
      (row) => {
        row.module = { candidates: {}, atomicClasses: 'p-4' };
      },
      (row) => {
        row.module = { candidates: {}, atomicClasses: [''] };
      },
      (row) => {
        row.module = { candidates: {}, precompiledCss: 4 };
      },
      (row) => {
        row.module = { candidates: {}, origins: [] };
      },
      (row) => {
        row.module = { candidates: {}, origins: { 'p-4': null } };
      },
      (row) => {
        row.module = { candidates: {}, origins: { 'p-4': { line: -1, column: 0 } } };
      },
      (row) => {
        row.module = { candidates: {}, origins: { 'p-4': { line: 0, column: 1.5 } } };
      },
    ];

    for (const mutate of invalidRows) {
      const payload = structuredClone(baseline);
      const row = (payload.entries as JsonRecord[])[0]!;
      mutate(row);
      await writeRawCache(context, payload);
      await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
    }

    const duplicate = structuredClone(baseline);
    (duplicate.entries as JsonRecord[]).push(structuredClone((duplicate.entries as JsonRecord[])[0]!));
    await writeRawCache(context, duplicate);
    await expect(readProjectScanCache(context, root)).resolves.toBeUndefined();
  });

  it('skips incompatible or oversized writes and removes temporary files after an atomic rename failure', async () => {
    const context = (await createContext())!;
    const entries = new Map<string, ProjectScanCacheEntry>([
      [join(root, 'component.tsx'), { sourceHash, module: validModule }],
    ]);

    await writeProjectScanCache({ ...context, compilerAbi: 'stale-abi' }, root, allocator, entries);
    await expect(readFile(context.fileName, 'utf8')).rejects.toThrow();

    await writeProjectScanCache(
      context,
      root,
      allocator,
      new Map([
        [
          join(root, 'large.tsx'),
          {
            sourceHash,
            module: { candidates: {}, precompiledCss: 'x'.repeat(64 * 1024 * 1024 + 1) },
          },
        ],
      ]),
    );
    await expect(readFile(context.fileName, 'utf8')).rejects.toThrow();

    await mkdir(context.fileName, { recursive: true });
    await expect(writeProjectScanCache(context, root, allocator, entries)).rejects.toThrow();
    const temporaryFiles = (await readdir(dirname(context.fileName))).filter((fileName) => fileName.endsWith('.tmp'));
    expect(temporaryFiles).toEqual([]);
  });

  it('resolves package versions through parent manifests and reports unavailable or unknown packages', async () => {
    const packageDirectory = join(root, 'node_modules', 'fixture-version');
    const entryDirectory = join(packageDirectory, 'dist');
    await mkdir(entryDirectory, { recursive: true });
    await writeFile(
      join(packageDirectory, 'package.json'),
      JSON.stringify({ name: 'fixture-version', version: '1.2.3' }),
    );
    const packageRequire = { resolve: () => join(entryDirectory, 'index.js') } as unknown as NodeRequire;
    await expect(resolvePackageVersion(packageRequire, 'fixture-version')).resolves.toBe('1.2.3');

    const deepDirectory = join(root, 'missing-manifests', 'one', 'two', 'three', 'four', 'five');
    await mkdir(deepDirectory, { recursive: true });
    const unknownRequire = { resolve: () => join(deepDirectory, 'index.js') } as unknown as NodeRequire;
    await expect(resolvePackageVersion(unknownRequire, 'missing-package')).resolves.toBe('unknown');

    await writeFile(
      join(deepDirectory, 'package.json'),
      JSON.stringify({ name: 'different-package', version: '1.0.0' }),
    );
    await expect(resolvePackageVersion(unknownRequire, 'missing-package')).resolves.toBe('unknown');

    const unavailableRequire = {
      resolve: () => {
        throw new Error('unresolvable dependency');
      },
    } as unknown as NodeRequire;
    await expect(resolvePackageVersion(unavailableRequire, 'missing-package')).resolves.toBe('unavailable');
    expect(() => hashJson(undefined)).toThrow('CSSX project cache values must be JSON serializable.');
    expect(mdxExtensionErrorCode(new Error('missing code'))).toBe('unknown');
    expect(mdxExtensionErrorCode(Object.assign(new Error('coded failure'), { code: 'EFAIL' }))).toBe('EFAIL');
  });
});

async function createContext(
  options: Record<string, unknown> = {},
  hasMdxSources = false,
): Promise<ProjectScanCacheContext | undefined> {
  return createProjectScanCacheContext(
    root,
    { mode: 'development', className: { variant: 'random' }, ...options } as never,
    compilerAbi,
    hasMdxSources,
  );
}

async function seedCache(context: ProjectScanCacheContext): Promise<JsonRecord> {
  await writeProjectScanCache(
    context,
    root,
    allocator,
    new Map([[join(root, 'component.tsx'), { sourceHash, module: validModule }]]),
  );
  return JSON.parse(await readFile(context.fileName, 'utf8')) as JsonRecord;
}

async function writeRawCache(context: ProjectScanCacheContext, serialized: JsonRecord, resign = true): Promise<void> {
  const payload = { ...serialized };
  delete payload.checksum;
  const checksum = resign ? createHash('sha256').update(JSON.stringify(payload)).digest('hex') : serialized.checksum;
  await writeFile(context.fileName, JSON.stringify({ ...payload, checksum }));
}
