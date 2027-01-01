import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';
import { randomInt } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { stableId } from '../core/options';
import type { TransformResult } from './transform-cssx-module';

/** Default number of characters in compact production class names. */
const DEFAULT_CLASS_NAME_LENGTH = 3;
/** Minimum and maximum supported compact production class-name lengths. */
const MIN_CLASS_NAME_LENGTH = 2;
/** Maximum supported compact production class-name length. */
const MAX_CLASS_NAME_LENGTH = 32;
/** Characters allowed in the first position of a compact class name. */
const INITIAL_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_';
/** Characters allowed in the remaining positions of a compact class name. */
const OTHER_CHARACTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Delay between attempts to acquire the shared compact map. */
const LOCK_RETRY_MS = 20;
/** Maximum time a build waits for another process to update its compact map. */
const LOCK_TIMEOUT_MS = 5 * 60_000;

/** Persistent mapping shared by discovery and emission processes. */
interface CompactClassNameManifest {
  readonly version: 3;
  readonly length: number;
  readonly sealed: boolean;
  readonly generated: readonly string[];
  readonly names: Readonly<Record<string, string>>;
  readonly reserved: readonly string[];
}

/** Rewrites one production transform using the map shared by a CSSX build command. */
export function compactTransformClassNames(
  result: TransformResult,
  classNameLength?: number,
  sourceSyntax?: 'svelte',
): Promise<TransformResult>;
export function compactTransformClassNames(
  result: null,
  classNameLength?: number,
  sourceSyntax?: 'svelte',
): Promise<null>;
export function compactTransformClassNames(
  result: TransformResult | null,
  classNameLength?: number,
  sourceSyntax?: 'svelte',
): Promise<TransformResult | null>;
export async function compactTransformClassNames(
  result: TransformResult | null,
  classNameLength = DEFAULT_CLASS_NAME_LENGTH,
  sourceSyntax?: 'svelte',
): Promise<TransformResult | null> {
  if (!result) {
    return null;
  }
  const fileName = process.env.CSSX_CLASS_NAME_MAP;
  const phase = process.env.CSSX_CLASS_NAME_PHASE;
  if (!fileName || (phase !== 'discover' && phase !== 'emit')) {
    return result;
  }
  assertCompactClassNameLength(classNameLength);

  const generatedNames = generatedClassNames(result);
  const reservedNames = await readCompactClassNameTokens(result.code, classNameLength);
  const generatedNameSet = new Set(generatedNames);
  const passthroughNames = reservedNames.filter((className) => !generatedNameSet.has(className));
  const manifestPath = resolve(fileName);
  const names = await updateCompactClassNameManifest(
    manifestPath,
    generatedNames,
    phase,
    passthroughNames,
    classNameLength,
  );
  if (phase === 'discover' || generatedNames.length === 0) {
    return result;
  }
  const outputMap = new Map(
    generatedNames
      .filter((className) => names[className] !== undefined)
      .map((className) => [className, names[className]!] as const),
  );
  let compactedCode: string;
  let compactedMap = result.map;
  if (sourceSyntax === 'svelte') {
    compactedCode = replaceClassTokens(result.code, outputMap);
  } else {
    const { transformAsync } = await import('@babel/core');
    const transformedCode = await transformAsync(result.code, {
      babelrc: false,
      configFile: false,
      filename: 'cssx-compact-output.tsx',
      parserOpts: { plugins: ['jsx', 'typescript'] },
      sourceMaps: true,
      inputSourceMap: result.map as never,
      plugins: [
        () => ({
          visitor: {
            StringLiteral(path: NodePath<babelTypes.StringLiteral>) {
              const compacted = replaceClassTokens(path.node.value, outputMap);
              if (compacted !== path.node.value) {
                path.node.value = compacted;
              }
            },
            TemplateElement(path: NodePath<babelTypes.TemplateElement>) {
              const compacted = replaceClassTokens(path.node.value.cooked ?? path.node.value.raw, outputMap);
              if (compacted !== (path.node.value.cooked ?? path.node.value.raw)) {
                path.node.value.raw = compacted;
                path.node.value.cooked = compacted;
              }
            },
          },
        }),
      ],
    });
    compactedCode = transformedCode!.code!;
    compactedMap = transformedCode!.map as TransformResult['map'];
  }

  const compactedCandidates = Object.fromEntries(
    Object.entries(result.candidates).map(([candidate, classNames]) => [
      candidate,
      replaceClassNames(classNames, outputMap),
    ]),
  );
  const compactedComposites = Object.fromEntries(
    Object.entries(result.composites).map(([className, classNames]) => [
      replaceClassNames(className, outputMap),
      classNames.map((item) => replaceClassNames(item, outputMap)),
    ]),
  );
  const compactedCompositionCandidates = result.compositionCandidates
    ? Object.fromEntries(
        Object.entries(result.compositionCandidates).map(([className, candidates]) => [
          replaceClassNames(className, outputMap),
          candidates,
        ]),
      )
    : undefined;
  const compactedCompositionTraces = result.compositionTraces?.map((trace) => ({
    ...trace,
    classNames: trace.classNames.map((className) => replaceClassNames(className, outputMap)),
  }));
  const rules = result.rules.map((rule) => {
    const css = replaceCssSelectors(rule.css, outputMap);
    return { className: `cssx-${stableId(css)}`, css };
  });

  return {
    ...result,
    code: compactedCode,
    rules,
    candidates: compactedCandidates,
    composites: compactedComposites,
    ...(compactedCompositionCandidates ? { compositionCandidates: compactedCompositionCandidates } : {}),
    ...(compactedCompositionTraces ? { compositionTraces: compactedCompositionTraces } : {}),
    atomicClasses: result.atomicClasses.map((className) => replaceClassNames(className, outputMap)),
    ...(result.precompiledCss !== undefined
      ? { precompiledCss: replaceCssSelectors(result.precompiledCss, outputMap) }
      : {}),
    map: compactedMap,
  };
}

/** Returns generated classes emitted by compiler metadata for one module. */
function generatedClassNames(result: TransformResult): string[] {
  const names = new Set<string>();
  for (const [candidate, className] of Object.entries(result.candidates)) {
    if (candidate !== className) {
      for (const token of className.split(/\s+/).filter(Boolean)) {
        names.add(token);
      }
    }
  }
  for (const className of result.atomicClasses) {
    names.add(className);
  }
  for (const className of Object.keys(result.composites)) {
    names.add(className);
  }
  return [...names].sort();
}

/** Replaces whitespace-separated generated class tokens in compiler metadata. */
function replaceClassNames(value: string, names: ReadonlyMap<string, string>): string {
  return replaceClassTokens(value, names);
}

/** Replaces only complete class tokens and preserves whitespace exactly. */
function replaceClassTokens(value: string, names: ReadonlyMap<string, string>): string {
  return value.replace(/[A-Za-z0-9_-]+/g, (token) => names.get(token) ?? token);
}

/** Rewrites generated class selectors in CSS while preserving declarations and order. */
function replaceCssSelectors(css: string, names: ReadonlyMap<string, string>): string {
  let result = css;
  for (const [className, compactName] of names) {
    result = result.replace(
      new RegExp(`\\.${escapeRegularExpression(className)}(?![A-Za-z0-9_-])`, 'g'),
      `.${compactName}`,
    );
  }
  return result;
}

/** Escapes a generated class name for use in a regular expression. */
function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Validates and updates the shared map while holding an inter-process lock. */
export async function updateCompactClassNameManifest(
  manifestPath: string,
  generatedNames: readonly string[],
  phase: 'discover' | 'emit',
  reservedNames: readonly string[] = [],
  classNameLength = DEFAULT_CLASS_NAME_LENGTH,
): Promise<Readonly<Record<string, string>>> {
  assertCompactClassNameLength(classNameLength);
  return withManifestLock(manifestPath, async () => {
    const manifest = await readManifest(manifestPath, phase, classNameLength);
    if (phase === 'emit') {
      const mappedOutputs = new Set(Object.values(manifest.names));
      for (const className of generatedNames) {
        if (!manifest.names[className] && !mappedOutputs.has(className)) {
          throw new Error(`CSSX compact class-name map is missing generated class "${className}".`);
        }
      }
      if (reservedNames.some((className) => !manifest.reserved.includes(className))) {
        throw new Error(
          `CSSX compact class-name map is missing a caller-owned ${classNameLength}-character class reservation.`,
        );
      }
      return manifest.names;
    }
    if (manifest.sealed) {
      throw new Error('CSSX cannot add classes to a sealed compact class-name map.');
    }

    const generated = new Set(manifest.generated);
    for (const className of generatedNames) {
      generated.add(className);
    }
    const reserved = new Set(manifest.reserved);
    for (const className of reservedNames) {
      reserved.add(className);
    }
    const updated: CompactClassNameManifest = {
      version: 3,
      length: classNameLength,
      sealed: false,
      generated: [...generated].sort(),
      names: {},
      reserved: [...reserved].sort(),
    };
    await writeManifest(manifestPath, updated);
    return updated.names;
  });
}

/** Creates an empty manifest for discovery or requires an existing sealed one for emission. */
async function readManifest(
  path: string,
  phase: 'discover' | 'emit',
  expectedLength?: number,
): Promise<CompactClassNameManifest> {
  try {
    const value = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
    if (value.version === 1 || value.version === 2) {
      const legacyLength = value.version === 1 ? 'five' : 'four';
      throw new Error(
        `CSSX compact class-name map uses the legacy ${legacyLength}-character format: ${path}. Remove the build session directory and rerun discovery to create a map with the configured length.`,
      );
    }
    if (
      value.version !== 3 ||
      !isCompactClassNameLength(value.length) ||
      typeof value.sealed !== 'boolean' ||
      !Array.isArray(value.generated) ||
      !value.names ||
      typeof value.names !== 'object' ||
      Array.isArray(value.names) ||
      !Array.isArray(value.reserved)
    ) {
      throw new Error(`CSSX compact class-name map has an unsupported format: ${path}`);
    }
    if (expectedLength !== undefined && value.length !== expectedLength) {
      throw new Error(
        `CSSX compact class-name map uses ${value.length} characters, but this build is configured for ${expectedLength}. Remove the build session directory and rerun discovery.`,
      );
    }
    const seen = new Set<string>();
    for (const original of value.generated) {
      if (typeof original !== 'string' || !original || seen.has(original)) {
        throw new Error(`CSSX compact class-name map contains an invalid generated identity: ${String(original)}`);
      }
      seen.add(original);
    }
    const generated = new Set(value.generated as string[]);
    const compactIdentities = new Set(
      [...generated].filter((original) => isCompactClassName(original, value.length as number)),
    );
    seen.clear();
    for (const compact of value.reserved) {
      if (typeof compact !== 'string' || !isCompactClassName(compact, value.length) || seen.has(compact)) {
        throw new Error(`CSSX compact class-name map contains an invalid reserved name: ${String(compact)}`);
      }
      seen.add(compact);
    }
    for (const [original, compact] of Object.entries(value.names)) {
      if (
        !original ||
        !generated.has(original) ||
        typeof compact !== 'string' ||
        !isCompactClassName(compact, value.length) ||
        seen.has(compact) ||
        compactIdentities.has(compact)
      ) {
        throw new Error(`CSSX compact class-name map contains an invalid or colliding entry: ${original}`);
      }
      seen.add(compact);
    }
    if (phase === 'emit' && !value.sealed) {
      throw new Error(`CSSX compact class-name map must be sealed before emission: ${path}`);
    }
    if (value.sealed && Object.keys(value.names).length !== generated.size) {
      throw new Error(`CSSX compact class-name map is incomplete: ${path}`);
    }
    return {
      version: 3,
      length: value.length,
      sealed: value.sealed as boolean,
      generated: value.generated as string[],
      names: value.names as Record<string, string>,
      reserved: value.reserved as string[],
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    if (phase === 'emit') {
      throw new Error(`CSSX compact class-name map does not exist: ${path}`);
    }
    return {
      version: 3,
      length: expectedLength ?? DEFAULT_CLASS_NAME_LENGTH,
      sealed: false,
      generated: [],
      names: {},
      reserved: [],
    };
  }
}

/** Collects caller-owned compact tokens from generated module class values. */
async function readCompactClassNameTokens(code: string, classNameLength: number): Promise<string[]> {
  const names = new Set<string>();
  const { transformAsync } = await import('@babel/core');
  try {
    await transformAsync(code, {
      babelrc: false,
      configFile: false,
      filename: 'cssx-compact-input.tsx',
      parserOpts: { plugins: ['jsx', 'typescript'] },
      ast: false,
      code: false,
      plugins: [
        () => ({
          visitor: {
            JSXAttribute(path: NodePath<babelTypes.JSXAttribute>) {
              if (isClassProperty(path.node.name)) {
                collectClassValue(path.get('value') as NodePath, names, classNameLength);
              }
            },
            ObjectProperty(path: NodePath<babelTypes.ObjectProperty>) {
              if (isClassProperty(path.node.key)) {
                collectClassValue(path.get('value') as NodePath, names, classNameLength);
              }
            },
            CallExpression(path: NodePath<babelTypes.CallExpression>) {
              const { callee, arguments: args } = path.node;
              if (callee.type === 'MemberExpression' && !callee.computed && callee.property.type === 'Identifier') {
                if (
                  callee.property.name === 'add' &&
                  callee.object.type === 'MemberExpression' &&
                  !callee.object.computed &&
                  callee.object.property.type === 'Identifier' &&
                  callee.object.property.name === 'classList'
                ) {
                  for (const argument of args) {
                    if (
                      argument.type === 'StringLiteral' ||
                      argument.type === 'TemplateLiteral' ||
                      argument.type === 'TaggedTemplateExpression'
                    ) {
                      collectStaticNodeValue(argument, names, classNameLength);
                    }
                  }
                }
                if (
                  callee.property.name === 'setAttribute' &&
                  args[0]?.type === 'StringLiteral' &&
                  isClassProperty(args[0])
                ) {
                  const value = args[1];
                  if (
                    value?.type === 'StringLiteral' ||
                    value?.type === 'TemplateLiteral' ||
                    value?.type === 'TaggedTemplateExpression'
                  ) {
                    collectStaticNodeValue(value, names, classNameLength);
                  }
                }
              }
            },
            VariableDeclarator(path: NodePath<babelTypes.VariableDeclarator>) {
              const id = path.node.id;
              if (
                id.type === 'Identifier' &&
                ['className', 'classNames', 'classList'].includes(id.name) &&
                path.node.init &&
                (path.node.init.type === 'StringLiteral' || path.node.init.type === 'TemplateLiteral')
              ) {
                collectStaticNodeValue(path.node.init, names, classNameLength);
              }
            },
          },
        }),
      ],
    });
  } catch {
    // Astro and Vue templates contain HTML outside JavaScript syntax. Preserve
    // their static class attributes without failing reservation discovery.
    const attributePattern = /(?:^|\s)class(?:Name)?\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (const match of code.matchAll(attributePattern)) {
      const classValue = match[1] === undefined ? match[2]! : match[1];
      collectCompactTokens(classValue, names, classNameLength);
    }
  }
  return [...names].sort();
}

/** Collects tokens from literals nested in a class-bearing property value. */
function collectClassValue(value: NodePath, names: Set<string>, classNameLength: number): void {
  if (value.isStringLiteral()) {
    collectCompactTokens(value.node.value, names, classNameLength);
    return;
  }
  value.traverse({
    StringLiteral(path: NodePath<babelTypes.StringLiteral>) {
      collectCompactTokens(path.node.value, names, classNameLength);
    },
    TemplateElement(path: NodePath<babelTypes.TemplateElement>) {
      collectCompactTokens(path.node.value.cooked ?? path.node.value.raw, names, classNameLength);
    },
  });
}

/** Collects literals from a static string or template expression. */
function collectStaticNodeValue(
  node: babelTypes.StringLiteral | babelTypes.TemplateLiteral | babelTypes.TaggedTemplateExpression,
  names: Set<string>,
  classNameLength: number,
): void {
  if (node.type === 'StringLiteral') {
    collectCompactTokens(node.value, names, classNameLength);
    return;
  }
  const template = node.type === 'TaggedTemplateExpression' ? node.quasi : node;
  for (const quasi of template.quasis) {
    collectCompactTokens(quasi.value.cooked ?? quasi.value.raw, names, classNameLength);
  }
}

/** Returns whether a property key names a class-bearing value. */
function isClassProperty(node: babelTypes.Node): boolean {
  return (
    ((node.type === 'JSXIdentifier' || node.type === 'Identifier') &&
      (node.name === 'class' || node.name === 'className')) ||
    (node.type === 'StringLiteral' && (node.value === 'class' || node.value === 'className'))
  );
}

/** Reserves static caller-owned class tokens in any module passed through a build. */
export async function reserveCompactClassNameTokens(
  code: string,
  classNameLength = DEFAULT_CLASS_NAME_LENGTH,
): Promise<void> {
  const fileName = process.env.CSSX_CLASS_NAME_MAP;
  const phase = process.env.CSSX_CLASS_NAME_PHASE;
  if (!fileName || (phase !== 'discover' && phase !== 'emit')) {
    return;
  }
  assertCompactClassNameLength(classNameLength);
  const names = await readCompactClassNameTokens(code, classNameLength);
  if (names.length > 0) {
    await updateCompactClassNameManifest(resolve(fileName), [], phase, names, classNameLength);
  }
}

/** Collects complete class-like tokens at the configured compact class-name length. */
function collectCompactTokens(value: string, names: Set<string>, classNameLength: number): void {
  const tokenPattern = new RegExp(
    `(?:^|[^A-Za-z0-9_-])([A-Za-z_][A-Za-z0-9_-]{${classNameLength - 1}})(?![A-Za-z0-9_-])`,
    'g',
  );
  for (const match of value.matchAll(tokenPattern)) {
    names.add(match[1]!);
  }
}

/** Draws another random name until it avoids current assignments and reservations. */
export function randomUnusedClassName(
  assigned: ReadonlySet<string>,
  createName: () => string,
  capacity = compactClassNameCapacity(DEFAULT_CLASS_NAME_LENGTH),
  classNameLength = DEFAULT_CLASS_NAME_LENGTH,
): string {
  assertCompactClassNameLength(classNameLength);
  if (assigned.size >= capacity) {
    throw new Error(`CSSX exhausted the ${classNameLength}-character production class-name space.`);
  }
  let className = createName();
  while (assigned.has(className)) {
    className = createName();
  }
  if (!isCompactClassName(className, classNameLength)) {
    throw new Error(`CSSX generated an invalid ${classNameLength}-character compact class name "${className}".`);
  }
  return className;
}

/** Writes one complete map through an atomic rename. */
export async function writeManifest(
  path: string,
  manifest: CompactClassNameManifest,
  renameTemporary: typeof rename = rename,
  removeTemporary: typeof rm = rm,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.${process.pid}.${randomCompactClassName()}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await renameTemporary(temporaryPath, path);
  } catch (error) {
    await removeTemporary(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Reserves the manifest while one process reads or updates its mapping. */
export async function withManifestLock<T>(
  path: string,
  operation: () => Promise<T>,
  openLock: typeof open = open,
  removeStaleLock: (lockPath: string) => Promise<boolean> = removeAbandonedLock,
): Promise<T> {
  const lockPath = `${path}.lock`;
  const started = Date.now();
  let lock: Awaited<ReturnType<typeof open>> | undefined;
  while (!lock) {
    await mkdir(dirname(path), { recursive: true });
    try {
      lock = await openLock(lockPath, 'wx');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
      if (await removeStaleLock(lockPath)) {
        continue;
      }
      if (Date.now() - started >= LOCK_TIMEOUT_MS) {
        throw new Error(`Timed out waiting for CSSX compact class-name map lock: ${lockPath}`);
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, LOCK_RETRY_MS));
    }
  }
  try {
    await lock.writeFile(`${process.pid}\n${Date.now()}\n`);
    return await operation();
  } finally {
    await lock.close();
    await rm(lockPath, { force: true });
  }
}

/** Removes a stale lock only after its owner process has exited. */
export async function removeAbandonedLock(
  path: string,
  readLock: (path: string, encoding: 'utf8') => Promise<string> = readFile,
  killProcess: typeof process.kill = process.kill,
  removeLock: typeof rm = rm,
): Promise<boolean> {
  let contents: string;
  try {
    contents = await readLock(path, 'utf8');
  } catch {
    return false;
  }
  const pid = Number(contents.split('\n', 1)[0]);
  if (!Number.isSafeInteger(pid) || pid < 1) {
    return false;
  }
  try {
    killProcess(pid, 0);
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      return false;
    }
    await removeLock(path, { force: true });
    return true;
  }
}

/** Seals a discovered map by assigning every generated identity a unique random name. */
export async function sealCompactClassNameManifest(path: string, createName = randomCompactClassName): Promise<number> {
  const manifestPath = resolve(path);
  return withManifestLock(manifestPath, async () => {
    const manifest = await readManifest(manifestPath, 'discover');
    if (manifest.sealed) {
      return Object.keys(manifest.names).length;
    }
    const names: Record<string, string> = {};
    const assigned = new Set([
      ...manifest.reserved,
      ...manifest.generated.filter((original) => isCompactClassName(original, manifest.length)),
    ]);
    for (const original of manifest.generated) {
      names[original] = randomUnusedClassName(
        assigned,
        () => createName(manifest.length),
        compactClassNameCapacity(manifest.length),
        manifest.length,
      );
      assigned.add(names[original]!);
    }
    await writeManifest(manifestPath, { ...manifest, sealed: true, names });
    return Object.keys(names).length;
  });
}

/** Generates one random name from the configured CSSX compact class alphabet. */
function randomCompactClassName(length = DEFAULT_CLASS_NAME_LENGTH): string {
  let className = INITIAL_CHARACTERS[randomInt(INITIAL_CHARACTERS.length)]!;
  for (let index = 1; index < length; index++) {
    className += OTHER_CHARACTERS[randomInt(OTHER_CHARACTERS.length)]!;
  }
  return className;
}

/** Returns whether a configured compact class-name length is supported. */
function isCompactClassNameLength(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= MIN_CLASS_NAME_LENGTH &&
    (value as number) <= MAX_CLASS_NAME_LENGTH
  );
}

/** Rejects invalid compact class-name lengths before they reach the manifest. */
function assertCompactClassNameLength(value: number): void {
  if (!isCompactClassNameLength(value)) {
    throw new Error('CSSX compactClassNameLength must be an integer from 2 through 32.');
  }
}

/** Checks a compact class name against the configured length and alphabet. */
function isCompactClassName(value: string, length: number): boolean {
  return new RegExp(`^[A-Za-z_][A-Za-z0-9_-]{${length - 1}}$`).test(value);
}

/** Returns the number of compact class names available at one length. */
function compactClassNameCapacity(length: number): number {
  return 53 * 64 ** (length - 1);
}
