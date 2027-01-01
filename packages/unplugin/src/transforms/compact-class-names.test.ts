import { open, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  compactTransformClassNames,
  removeAbandonedLock,
  randomUnusedClassName,
  reserveCompactClassNameTokens,
  sealCompactClassNameManifest,
  updateCompactClassNameManifest,
  withManifestLock,
  writeManifest,
} from './compact-class-names';
import type { TransformResult } from './transform-cssx-module';
import { transformCssxModule } from './transform-cssx-module';

const temporaryDirectories: string[] = [];

beforeEach(() => {
  vi.stubEnv('CSSX_DISABLE_NATIVE_COMPILER', '');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

it('retries a random collision and seals unique three-character names', async () => {
  const manifestPath = await createManifestPath();
  const draws = ['AaZ', 'AaZ', 'Q9X'];
  let drawIndex = 0;

  await updateCompactClassNameManifest(manifestPath, ['s1x-btest', 's2x-btest'], 'discover');
  expect(await sealCompactClassNameManifest(manifestPath, () => draws[drawIndex++]!)).toBe(2);
  const names = JSON.parse(await readFile(manifestPath, 'utf8')).names as Record<string, string>;
  expect(names).toEqual({ 's1x-btest': 'AaZ', 's2x-btest': 'Q9X' });
  await expect(updateCompactClassNameManifest(manifestPath, ['s1x-btest'], 'emit')).resolves.toEqual(names);
  await expect(updateCompactClassNameManifest(manifestPath, ['s3x-btest'], 'emit')).rejects.toThrow(
    'missing generated class "s3x-btest"',
  );
  await expect(sealCompactClassNameManifest(manifestPath)).resolves.toBe(2);
});

it('reserves caller-owned three-character classes before choosing generated names', async () => {
  const manifestPath = await createManifestPath();
  const draws = ['_a-', 'Z9X'];
  let drawIndex = 0;

  await updateCompactClassNameManifest(manifestPath, ['s1x-btest'], 'discover', ['_a-']);
  await sealCompactClassNameManifest(manifestPath, () => draws[drawIndex++]!);
  const names = JSON.parse(await readFile(manifestPath, 'utf8')).names as Record<string, string>;

  expect(names['s1x-btest']).toBe('Z9X');
  expect(JSON.parse(await readFile(manifestPath, 'utf8')).reserved).toEqual(['_a-']);
});

it('reserves generated identities that already match the compact output format', async () => {
  const manifestPath = await createManifestPath();
  const draws = ['s1x', 'AaZ', 's2x', 'Q9X'];
  let drawIndex = 0;

  await updateCompactClassNameManifest(manifestPath, ['s1x', 's2x'], 'discover');
  await sealCompactClassNameManifest(manifestPath, () => draws[drawIndex++]!);

  const names = JSON.parse(await readFile(manifestPath, 'utf8')).names as Record<string, string>;
  expect(names).toEqual({ s1x: 'AaZ', s2x: 'Q9X' });
});

it('reserves only static class-bearing values from pass-through modules', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');

  const source = [
    'const view = <div id="No0" className={condition ? "app" : `Xy9`} />;',
    'const tagged = <div className={tag`\\u{}`} />;',
    "createElement('span', { class: 'Btn', 'className': 'C10', id: 'No0' });",
    "root.classList.add('_a-', `T8Q`, dynamicClass, tag`\\u{}`);",
    "root['classList'].add('Bad');",
    "root.classList['add']('Bad');",
    "root.classList.remove('Bad');",
    'root.classList.add();',
    "element.setAttribute('class', 'Cls');",
    "element.setAttribute('className', `S9z`);",
    "element.setAttribute('id', 'No0');",
    "element.setAttribute('class', dynamicClass);",
    "element['setAttribute']('class', 'Bad');",
    'element.setAttribute();',
    "element.append('Bad');",
    "setAttribute('class', 'Bad');",
    "const className = 'Ok0';",
    'const classNames = `Pq1`;',
    'const classList = `Gh3`;',
    '{ let className; }',
    "const label = 'red';",
  ].join('\n');
  await reserveCompactClassNameTokens(source);

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { reserved: string[] };
  expect(manifest.reserved).toEqual(['Btn', 'C10', 'Cls', 'Gh3', 'Ok0', 'Pq1', 'S9z', 'T8Q', 'Xy9', '_a-', 'app']);
});

it('reserves static HTML class attributes when source parsing fails', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');

  const source = [
    '---',
    'const page = true;',
    '---',
    '<div class="Aaa"></div>',
    "<span className='Bbb'></span>",
    '<i class=""></i>',
  ].join('\n');
  await reserveCompactClassNameTokens(source);

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { reserved: string[] };
  expect(manifest.reserved).toEqual(['Aaa', 'Bbb']);
});

it('ignores inactive reservation discovery and source with no class tokens', async () => {
  vi.stubEnv('CSSX_CLASS_NAME_MAP', '');
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  await expect(reserveCompactClassNameTokens('const className = "app";')).resolves.toBeUndefined();

  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'invalid');
  await expect(reserveCompactClassNameTokens('const className = "app";')).resolves.toBeUndefined();

  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  await expect(reserveCompactClassNameTokens('const label = "red";')).resolves.toBeUndefined();
  await expect(readFile(manifestPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
});

it('finds caller classes in modules that do not import CSSX', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');

  await expect(
    transformCssxModule('export const view = <div className="app" />;', '/project/View.tsx', {
      mode: 'production',
    }),
  ).resolves.toBeNull();
  await updateCompactClassNameManifest(manifestPath, ['s1x-btest'], 'discover');
  const draws = ['app', 'B9Z'];
  let drawIndex = 0;
  await sealCompactClassNameManifest(manifestPath, () => draws[drawIndex++]!);

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as { names: Record<string, string> };
  expect(manifest.names['s1x-btest']).not.toBe('app');
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');
  await expect(
    transformCssxModule('export const view = <div className="app" />;', '/project/View.tsx', {
      mode: 'production',
    }),
  ).resolves.toBeNull();
});

it('uses a configured compact class-name length and rejects mixed-length sessions', async () => {
  const manifestPath = await createManifestPath();
  const draws = ['A0', 'Z9'];
  let drawIndex = 0;

  await updateCompactClassNameManifest(manifestPath, ['s1x-btest', 's2x-btest'], 'discover', [], 2);
  await sealCompactClassNameManifest(manifestPath, () => draws[drawIndex++]!);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
    length: number;
    names: Record<string, string>;
  };
  expect(manifest.length).toBe(2);
  expect(Object.values(manifest.names)).toEqual(['A0', 'Z9']);
  await expect(updateCompactClassNameManifest(manifestPath, [], 'emit', [], 3)).rejects.toThrow('configured for 3');
});

it('seals an absent discovery map with the default compact-name length', async () => {
  const manifestPath = await createManifestPath();

  await expect(sealCompactClassNameManifest(manifestPath)).resolves.toBe(0);
  await expect(readFile(manifestPath, 'utf8')).resolves.toContain('"length": 3');
});

it('rejects an invalid compact class-name length when the build map is active', async () => {
  vi.stubEnv('CSSX_CLASS_NAME_MAP', await createManifestPath());
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');

  await expect(compactTransformClassNames(transformResult(), 1)).rejects.toThrow('from 2 through 32');
});

it('fails before assignment when the compact class space is exhausted', () => {
  expect(() => randomUnusedClassName(new Set(), () => 'AaZ', 0)).toThrow('exhausted');
  expect(() => randomUnusedClassName(new Set(), () => 'unsafe')).toThrow('invalid 3-character compact class name');
});

it('rejects malformed or colliding compact maps before using them', async () => {
  const manifestPath = await createManifestPath();
  await writeFile(
    manifestPath,
    JSON.stringify({
      version: 3,
      length: 3,
      sealed: true,
      generated: ['s1x-btest', 's2x-btest'],
      names: { 's1x-btest': 'AaZ', 's2x-btest': 'AaZ' },
      reserved: [],
    }),
  );

  await expect(updateCompactClassNameManifest(manifestPath, ['s1x-btest'], 'emit')).rejects.toThrow(
    'invalid or colliding entry',
  );
});

it('rejects compact outputs that shadow another generated identity', async () => {
  const manifestPath = await createManifestPath();
  await writeFile(
    manifestPath,
    JSON.stringify({
      version: 3,
      length: 3,
      sealed: true,
      generated: ['AAA', 's1x-btest'],
      names: { AAA: 'BBB', 's1x-btest': 'AAA' },
      reserved: [],
    }),
  );

  await expect(updateCompactClassNameManifest(manifestPath, ['AAA'], 'emit')).rejects.toThrow(
    'invalid or colliding entry',
  );
});

it('remaps generated JavaScript, metadata, and selectors through the same session map', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original = transformResult();

  const discovered = await compactTransformClassNames(original);
  expect(discovered).toEqual(original);
  await sealCompactClassNameManifest(manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');
  const result = await compactTransformClassNames(original);
  const compactName = result.candidates['p-4']!;
  const compositeName = Object.keys(result.composites)[0]!;
  const css = result.rules[0]!.css;

  expect(compactName).toMatch(/^[A-Za-z_][A-Za-z0-9_-]{2}$/);
  expect(compositeName).toMatch(/^[A-Za-z_][A-Za-z0-9_-]{2}$/);
  expect(result.code).toContain(compactName);
  expect(result.code).toContain(compositeName);
  expect(css).toContain(`.${compactName}`);
  expect(css).toContain(`.${compositeName}`);
  expect(result.atomicClasses).toEqual([compactName]);

  const emitted = await compactTransformClassNames(original);
  expect(emitted.code).toBe(result.code);
  expect(emitted.rules).toEqual(result.rules);
  expect(JSON.parse(await readFile(manifestPath, 'utf8')).sealed).toBe(true);
});

it('rewrites generated class tokens in Svelte output without parsing the markup as JavaScript', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original = {
    ...transformResult(),
    code: '<main class="s1x-btest d1x-btest">CSSX</main>',
  };

  await compactTransformClassNames(original, undefined, 'svelte');
  await sealCompactClassNameManifest(manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');

  const result = await compactTransformClassNames(original, undefined, 'svelte');
  const names = JSON.parse(await readFile(manifestPath, 'utf8')).names as Record<string, string>;
  expect(result.code).toBe(`<main class="${names['s1x-btest']} ${names['d1x-btest']}">CSSX</main>`);
});

it('returns unchanged transforms when compaction is not active', async () => {
  const original = transformResult();
  await expect(compactTransformClassNames(null)).resolves.toBeNull();
  await expect(compactTransformClassNames(original)).resolves.toBe(original);
  vi.stubEnv('CSSX_CLASS_NAME_MAP', '/tmp/cssx-compact-ignored.json');
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'invalid');
  await expect(compactTransformClassNames(original)).resolves.toBe(original);
});

it('remaps template class tokens, composition traces, and precompiled utility CSS', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original = {
    ...transformResult(),
    code: `export const className = \`s1x-btest d1x-btest\`;`,
    compositionTraces: [{ classNames: ['d1x-btest'], candidates: ['p-4'] }],
    precompiledCss: '.s1x-btest{padding:1rem}',
  };
  await compactTransformClassNames(original);
  await sealCompactClassNameManifest(manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');
  const result = await compactTransformClassNames(original);
  const compactAtom = result.candidates['p-4']!;
  const compactComposite = Object.keys(result.composites)[0]!;

  expect(result.code).toContain(`\`${compactAtom} ${compactComposite}\``);
  expect(result.compositionTraces?.[0]?.classNames).toEqual([compactComposite]);
  expect(result.precompiledCss).toContain(`.${compactAtom}`);
});

it('handles absent optional metadata and unchanged string or template tokens', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original = {
    ...transformResult(),
    code: 'export const className = "unrelated";',
    compositionCandidates: undefined,
    compositionTraces: undefined,
  };
  await compactTransformClassNames(original);
  const names = ['W8Q', 'X8Q'];
  let nameIndex = 0;
  await sealCompactClassNameManifest(manifestPath, () => names[nameIndex++]!);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');

  const result = await compactTransformClassNames(original);
  expect(result.code).toContain('"unrelated"');
  expect(result.compositionCandidates).toBeUndefined();
  expect(result.compositionTraces).toBeUndefined();

  const invalidEscape = {
    ...original,
    code: 'export const className = tag`\\unicode`;',
  };
  await expect(compactTransformClassNames(invalidEscape)).resolves.toMatchObject({
    code: expect.stringContaining('tag`\\unicode`'),
  });
});

it('records caller reservations in discovery and requires them during emission', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original: TransformResult = {
    ...transformResult(),
    code: `export const className = '_a-';`,
    candidates: {},
    composites: {},
    atomicClasses: [],
  };
  await compactTransformClassNames(original);
  await sealCompactClassNameManifest(manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');
  await expect(compactTransformClassNames(original)).resolves.toBe(original);
  await expect(updateCompactClassNameManifest(manifestPath, [], 'emit', ['Zz9'])).rejects.toThrow(
    'missing a caller-owned 3-character class reservation',
  );
});

it('rejects additions after sealing and emission from an absent manifest', async () => {
  const manifestPath = await createManifestPath();
  await updateCompactClassNameManifest(manifestPath, ['s1x-btest'], 'discover');
  await sealCompactClassNameManifest(manifestPath);
  await expect(updateCompactClassNameManifest(manifestPath, ['s2x-btest'], 'discover')).rejects.toThrow(
    'cannot add classes to a sealed',
  );
  await expect(
    updateCompactClassNameManifest(manifestPath.replace('classnames.json', 'missing.json'), [], 'emit'),
  ).rejects.toThrow('does not exist');
  const unsealedPath = await createManifestPath();
  await updateCompactClassNameManifest(unsealedPath, ['s1x-btest'], 'discover');
  await expect(updateCompactClassNameManifest(unsealedPath, [], 'emit')).rejects.toThrow('must be sealed');
});

it('waits for an active manifest lock and times out when its owner does not release it', async () => {
  const manifestPath = await createManifestPath();
  await writeFile(`${manifestPath}.lock`, 'held');
  const releaseLock = setTimeout(() => {
    void rm(`${manifestPath}.lock`, { force: true });
  }, 5);
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).resolves.toEqual({});
  clearTimeout(releaseLock);

  await writeFile(`${manifestPath}.lock`, 'held');
  const now = vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(300_000);
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).rejects.toThrow('Timed out waiting');
  now.mockRestore();
});

it('cleans up an atomic map write when the destination cannot be replaced', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-compact-write-test-'));
  temporaryDirectories.push(directory);
  const destination = join(directory, 'classnames.json');
  const renameFailure = new Error('rename failed');
  const renameTemporary = vi.fn().mockRejectedValue(renameFailure);
  const removeTemporary = vi.fn().mockRejectedValue(new Error('cleanup failed'));

  await expect(
    writeManifest(
      destination,
      { version: 3, length: 3, sealed: false, generated: [], names: {}, reserved: [] },
      renameTemporary as never,
      removeTemporary as never,
    ),
  ).rejects.toBe(renameFailure);
  expect(removeTemporary).toHaveBeenCalledOnce();
});

it('propagates a non-contention error while acquiring the manifest lock', async () => {
  const manifestPath = await createManifestPath();
  const openFailure = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  const openLock = vi.fn().mockRejectedValue(openFailure);

  await expect(withManifestLock(manifestPath, async () => undefined, openLock as never)).rejects.toBe(openFailure);
});

it('clears stale locks and keeps active or unreadable locks in place', async () => {
  const manifestPath = await createManifestPath();
  const lockPath = `${manifestPath}.lock`;
  await writeFile(lockPath, `${process.pid}\n`);
  await expect(removeAbandonedLock(lockPath)).resolves.toBe(false);

  const activeRead = vi.fn().mockResolvedValue(`${process.pid}\n`);
  const deniedKill = vi.fn().mockImplementation(() => {
    throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
  });
  await expect(removeAbandonedLock(lockPath, activeRead, deniedKill as never)).resolves.toBe(false);

  const invalidRead = vi.fn().mockResolvedValue('not-a-pid\n');
  await expect(removeAbandonedLock(lockPath, invalidRead)).resolves.toBe(false);
  const missingRead = vi.fn().mockRejectedValue(Object.assign(new Error('not found'), { code: 'ENOENT' }));
  await expect(removeAbandonedLock(lockPath, missingRead as never)).resolves.toBe(false);

  const deadRead = vi.fn().mockResolvedValue('123456789\n');
  const deadKill = vi.fn().mockImplementation(() => {
    throw Object.assign(new Error('process exited'), { code: 'ESRCH' });
  });
  await expect(removeAbandonedLock(lockPath, deadRead, deadKill as never)).resolves.toBe(true);
  await expect(readFile(lockPath, 'utf8')).rejects.toThrow();
});

it('retries lock acquisition after removing a stale owner lock', async () => {
  const manifestPath = await createManifestPath();
  const openLock = vi
    .fn()
    .mockRejectedValueOnce(Object.assign(new Error('lock exists'), { code: 'EEXIST' }))
    .mockImplementation((path: string, flags: string) => open(path, flags as 'wx'));
  const removeStaleLock = vi.fn().mockResolvedValueOnce(true);

  await expect(withManifestLock(manifestPath, async () => 'updated', openLock as never, removeStaleLock)).resolves.toBe(
    'updated',
  );
  expect(openLock).toHaveBeenCalledTimes(2);
  expect(removeStaleLock).toHaveBeenCalledOnce();
});

it.each([
  [{ version: 4, length: 3, sealed: false, generated: [], names: {}, reserved: [] }, 'unsupported format'],
  [{ version: 3, length: 3, sealed: false, generated: [''], names: {}, reserved: [] }, 'invalid generated identity'],
  [
    { version: 3, length: 3, sealed: false, generated: ['s1x', 's1x'], names: {}, reserved: [] },
    'invalid generated identity',
  ],
  [
    { version: 3, length: 3, sealed: false, generated: [], names: {}, reserved: ['AaZ', 'AaZ'] },
    'invalid reserved name',
  ],
  [{ version: 3, length: 3, sealed: false, generated: [], names: {}, reserved: ['Aa0Z'] }, 'invalid reserved name'],
  [{ version: 3, length: 3, sealed: false, generated: [], names: {}, reserved: ['Bad!'] }, 'invalid reserved name'],
  [
    { version: 3, length: 3, sealed: false, generated: [], names: { missing: 'AaZ' }, reserved: [] },
    'invalid or colliding entry',
  ],
  [
    { version: 3, length: 3, sealed: false, generated: ['s1x'], names: { s1x: 'AaZ' }, reserved: ['AaZ'] },
    'invalid or colliding entry',
  ],
  [{ version: 3, length: 3, sealed: true, generated: ['s1x'], names: {}, reserved: [] }, 'incomplete'],
  [{ version: 3, length: 33, sealed: false, generated: [], names: {}, reserved: [] }, 'unsupported format'],
])('rejects an incompatible map %j', async (manifest, message) => {
  const manifestPath = await createManifestPath();
  await writeFile(manifestPath, JSON.stringify(manifest));
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).rejects.toThrow(message);
});

it('gives migration instructions for older four- and five-character session maps', async () => {
  const manifestPath = await createManifestPath();
  await writeFile(manifestPath, JSON.stringify({ version: 1, sealed: true, generated: [], names: {}, reserved: [] }));
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).rejects.toThrow(
    'legacy five-character format',
  );
  await writeFile(manifestPath, JSON.stringify({ version: 2, sealed: true, generated: [], names: {}, reserved: [] }));
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).rejects.toThrow(
    'legacy four-character format',
  );
});

it('rejects invalid JSON and a directory at the map path', async () => {
  const manifestPath = await createManifestPath();
  await writeFile(manifestPath, '{');
  await expect(updateCompactClassNameManifest(manifestPath, [], 'discover')).rejects.toThrow();

  const directoryPath = await mkdtemp(join(tmpdir(), 'cssx-compact-map-dir-'));
  temporaryDirectories.push(directoryPath);
  await expect(updateCompactClassNameManifest(directoryPath, [], 'discover')).rejects.toThrow();
});

it('keeps caller-owned classes out of the compact map', async () => {
  const manifestPath = await createManifestPath();
  vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
  vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
  const original = {
    ...transformResult(),
    code: `export const className = 'external-class _a- s1x-btest';`,
    candidates: { 'p-4': 's1x-btest', 'external-class': 'external-class' },
  };
  const result = await compactTransformClassNames(original);

  expect(result).toEqual(original);
  expect(JSON.parse(await readFile(manifestPath, 'utf8')).reserved).toContain('_a-');
});

async function createManifestPath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'cssx-compact-test-'));
  temporaryDirectories.push(directory);
  return join(directory, 'classnames.json');
}

function transformResult(): TransformResult {
  return {
    code: `export const className = 's1x-btest d1x-btest';`,
    rules: [{ className: 'cssx-test', css: '.s1x-btest{padding:1rem}.d1x-btest{padding:1rem}' }],
    candidates: { 'p-4': 's1x-btest' },
    composites: { 'd1x-btest': ['s1x-btest'] },
    compositionCandidates: { 'd1x-btest': ['p-4'] },
    atomicClasses: ['s1x-btest'],
    origins: {},
    cssOnlySignature: '',
  };
}
