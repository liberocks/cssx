import { classifyUtility, describeUtilityRecipe, parseTheme } from '@cssxio/compiler';

import type { CssxSourceModule } from '../native/stylesheet-types';
import { normalizeSourceId } from './normalize-source-id';
import type { CssxPluginOptions } from './options';

/** Read-only explanation of one emitted declaration. */
export interface CssxDebugDeclaration {
  readonly candidate: string;
  readonly className: string;
  readonly scope: string;
  readonly group: string;
  readonly property: string;
  readonly value: string;
  readonly outcome: 'emitted' | 'superseded' | 'unresolved';
  readonly atRule?: string;
  readonly selectorSuffix?: string;
}

/** One source utility that contributes to a generated selector. */
export interface CssxDebugContributor {
  readonly candidate: string;
  readonly source: string;
  readonly line: number;
  readonly column: number;
}

/** Compiler-proven conflict between utilities in one supported static composition. */
export interface CssxDebugConflict {
  readonly scope: string;
  readonly supersededGroup: string;
  readonly supersededCandidate: string;
  readonly supersededClassName: string;
  readonly winningCandidate: string;
  readonly winningClassName: string;
  readonly winningGroup: string;
  readonly reason: 'later-cssx-utility-clears-group';
}

/** One generated selector with its known contributors, declarations, and composition evidence. */
export interface CssxDebugFragment {
  readonly className: string;
  readonly contributors: readonly CssxDebugContributor[];
  readonly declarations: readonly CssxDebugDeclaration[];
  readonly conflicts: readonly CssxDebugConflict[];
  readonly selectorFound: boolean;
}

/** Structured output explaining CSSX classes, stylesheet coverage, and optional inspector metadata. */
export interface CssxDebugReport {
  readonly version: 2;
  readonly naming: { readonly mode: string; readonly reason: string };
  readonly coordination: { readonly mode: string; readonly manifestPath?: string };
  readonly classes: readonly {
    readonly className: string;
    readonly module: string;
    readonly utilities: readonly string[];
    readonly line: number;
    readonly column: number;
    readonly selectorFound: boolean;
  }[];
  readonly serverClientMappings: {
    readonly status: 'manifest-shared' | 'consistent-in-process' | 'mismatch';
    readonly conflicts: readonly string[];
  };
  readonly inspector: {
    readonly version: 1;
    readonly semantics: 'cssx-compiler-utility-conflicts';
    readonly fragments: readonly CssxDebugFragment[];
  };
}

/** Mutable collections used while assembling one inspector fragment. */
interface MutableFragment {
  readonly contributors: Map<string, CssxDebugContributor>;
  readonly declarations: Map<string, CssxDebugDeclaration>;
  readonly conflicts: Map<string, CssxDebugConflict>;
}

/** Conflict decisions and declaration outcomes for one statically recorded composition. */
interface CompositionTrace {
  readonly conflicts: readonly CssxDebugConflict[];
  readonly outcomeByAtom: ReadonlyMap<string, 'emitted' | 'superseded'>;
}

/** Builds an inspectable report from transformed module records and emitted CSS. */
export function createCssxDebugReport(
  modules: readonly CssxSourceModule[],
  css: string,
  options: CssxPluginOptions,
  root = process.cwd(),
): CssxDebugReport {
  const mode =
    (options.mode === 'development' ? 'source' : options.naming) ??
    (options.stableClassNames
      ? 'source'
      : options.className?.variant === 'random'
        ? 'hash'
        : (options.className?.variant ?? 'serial'));
  const reason =
    options.mode === 'development'
      ? 'development emits authored utility names'
      : options.stableClassNames
        ? 'stableClassNames compatibility option selects source-addressed composites'
        : options.naming
          ? 'explicit naming option'
          : options.className?.variant
            ? 'className.variant option'
            : 'default serial naming';
  const entries = new Map<string, { module: string; utilities: Set<string>; line: number; column: number }>();
  const mappings = new Map<string, Set<string>>();
  const fragments = new Map<string, MutableFragment>();
  const theme = parseTheme(options.theme);
  const recipes = new Map<string, ReturnType<typeof describeUtilityRecipe>>();
  const classesByCandidate = new Map<string, readonly string[]>();
  const candidateRecords = new Map<
    string,
    Array<{
      readonly source: string;
      readonly line: number;
      readonly column: number;
      readonly classNames: readonly string[];
    }>
  >();
  const candidatesByAtom = new Map<string, string[]>();
  for (const module of modules) {
    const source = normalizeSourceId(module.id, root);
    for (const [candidate, classValue] of Object.entries(module.candidates)) {
      const classNames = classValue.split(/\s+/).filter(Boolean);
      const origin = module.origins?.[candidate];
      const record = {
        source,
        line: (origin?.line ?? 0) + 1,
        column: (origin?.column ?? 0) + 1,
        classNames,
      };
      const records = candidateRecords.get(candidate) ?? [];
      records.push(record);
      candidateRecords.set(candidate, records);
      for (const className of classNames) {
        const candidates = candidatesByAtom.get(className) ?? [];
        candidates.push(candidate);
        candidatesByAtom.set(className, candidates);
      }
    }
  }

  const fragmentFor = (className: string): MutableFragment => {
    let fragment = fragments.get(className);
    if (!fragment) {
      fragment = { contributors: new Map(), declarations: new Map(), conflicts: new Map() };
      fragments.set(className, fragment);
    }
    return fragment;
  };
  const recipeFor = (candidate: string): ReturnType<typeof describeUtilityRecipe> | undefined => {
    if (recipes.has(candidate)) {
      return recipes.get(candidate);
    }
    try {
      const recipe = describeUtilityRecipe(candidate, theme);
      recipes.set(candidate, recipe);
      return recipe;
    } catch {
      return undefined;
    }
  };
  const classNamesForCandidate = (candidate: string, moduleId: string): readonly string[] =>
    classesByCandidate.get(`${moduleId}\0${candidate}`) ?? candidateRecords.get(candidate)?.[0]?.classNames ?? [];
  const addContributors = (fragment: MutableFragment, candidate: string, fallback: CssxDebugContributor): void => {
    const records = candidateRecords.get(candidate);
    if (!records?.length) {
      fragment.contributors.set(contributorKey(fallback), fallback);
      return;
    }
    for (const record of records) {
      const contributor: CssxDebugContributor = {
        candidate,
        source: record.source,
        line: record.line,
        column: record.column,
      };
      fragment.contributors.set(contributorKey(contributor), contributor);
    }
  };

  for (const module of [...modules].sort((left, right) => left.id.localeCompare(right.id))) {
    const moduleSource = normalizeSourceId(module.id, root);
    const utilitiesByAtom = new Map<string, string[]>();
    const tracedSourceClasses = new Set<string>();
    for (const [candidate, classValue] of Object.entries(module.candidates)) {
      const classNames = classValue.split(/\s+/).filter(Boolean);
      classesByCandidate.set(`${module.id}\0${candidate}`, classNames);
      const group = mappings.get(candidate) ?? new Set<string>();
      group.add(classValue);
      mappings.set(candidate, group);
      const sourceOrigin = module.origins?.[candidate];
      const entry = entries.get(classValue) ?? {
        module: moduleSource,
        utilities: new Set<string>(),
        line: sourceOrigin?.line ?? 0,
        column: sourceOrigin?.column ?? 0,
      };
      entry.utilities.add(candidate);
      entries.set(classValue, entry);

      classNames.forEach((className, atomIndex) => {
        const fragment = fragmentFor(className);
        const contributor: CssxDebugContributor = {
          candidate,
          source: moduleSource,
          line: (sourceOrigin?.line ?? 0) + 1,
          column: (sourceOrigin?.column ?? 0) + 1,
        };
        fragment.contributors.set(contributorKey(contributor), contributor);
        addDeclarations(fragment, candidate, className, atomIndex, recipeFor(candidate), 'emitted');
        const atomUtilities = utilitiesByAtom.get(className) ?? [];
        atomUtilities.push(candidate);
        utilitiesByAtom.set(className, atomUtilities);
      });
    }
    for (const [className, atomicClasses] of Object.entries(module.composites ?? {})) {
      const classCandidates = module.compositionCandidates?.[className] ?? [
        ...new Set(
          atomicClasses.flatMap((atomicClass) => [
            ...(utilitiesByAtom.get(atomicClass) ?? []),
            ...(candidatesByAtom.get(atomicClass) ?? []),
          ]),
        ),
      ];
      const fragment = fragmentFor(className);
      const trace = module.compositionCandidates?.[className]
        ? traceComposition(
            classCandidates,
            (candidate) => recipeFor(candidate),
            (candidate) => classNamesForCandidate(candidate, module.id),
          )
        : undefined;
      for (const candidate of classCandidates) {
        const sourceOrigin = module.origins?.[candidate];
        const contributor: CssxDebugContributor = {
          candidate,
          source: moduleSource,
          line: (sourceOrigin?.line ?? 0) + 1,
          column: (sourceOrigin?.column ?? 0) + 1,
        };
        addContributors(fragment, candidate, contributor);
        const candidateClasses = classNamesForCandidate(candidate, module.id);
        const atomIndex = Math.max(
          0,
          candidateClasses.findIndex((item) => atomicClasses.includes(item)),
        );
        const recipe = recipeFor(candidate);
        const atomCount = recipe?.atoms.length ?? 0;
        for (let index = 0; index < atomCount; index++) {
          const outcome = trace ? trace.outcomeByAtom.get(`${candidate}\0${index}`)! : 'emitted';
          addDeclarations(fragment, candidate, candidateClasses[index] ?? className, index, recipe, outcome);
        }
        if (atomCount === 0) {
          addDeclarations(fragment, candidate, className, atomIndex, recipe, 'unresolved');
        }
      }
      for (const conflict of trace?.conflicts ?? []) {
        fragment.conflicts.set(conflictKey(conflict), conflict);
      }
      const existing = entries.get(className) ?? {
        module: moduleSource,
        utilities: new Set<string>(),
        line: classCandidates[0] ? (module.origins?.[classCandidates[0]]?.line ?? 0) : 0,
        column: classCandidates[0] ? (module.origins?.[classCandidates[0]]?.column ?? 0) : 0,
      };
      for (const candidate of classCandidates) {
        existing.utilities.add(candidate);
      }
      entries.set(className, existing);
    }
    for (const composition of module.compositionTraces ?? []) {
      const trace = traceComposition(
        composition.candidates,
        (candidate) => recipeFor(candidate),
        (candidate) => classNamesForCandidate(candidate, module.id),
      );
      for (const className of composition.classNames) {
        const contributesCss = composition.candidates.some((candidate) =>
          classNamesForCandidate(candidate, module.id).includes(className),
        );
        if (!contributesCss) {
          continue;
        }
        tracedSourceClasses.add(className);
        const fragment = fragmentFor(className);
        for (const candidate of composition.candidates) {
          const sourceOrigin = module.origins?.[candidate];
          const contributor: CssxDebugContributor = {
            candidate,
            source: moduleSource,
            line: (sourceOrigin?.line ?? 0) + 1,
            column: (sourceOrigin?.column ?? 0) + 1,
          };
          const candidateClasses = classNamesForCandidate(candidate, module.id);
          const atomCount = recipeFor(candidate)?.atoms.length ?? 0;
          for (let index = 0; index < atomCount; index++) {
            const atomClassName = candidateClasses[index] ?? className;
            const supersededByClass = trace.conflicts.some(
              (conflict) =>
                conflict.supersededCandidate === candidate &&
                conflict.supersededClassName === atomClassName &&
                conflict.winningClassName === className,
            );
            if (atomClassName !== className && !supersededByClass) {
              continue;
            }
            addContributors(fragment, candidate, contributor);
            addDeclarations(
              fragment,
              candidate,
              atomClassName,
              index,
              recipeFor(candidate),
              /* v8 ignore next -- traceComposition records an outcome for every resolved recipe atom. */
              trace.outcomeByAtom.get(`${candidate}\0${index}`) ?? 'unresolved',
            );
          }
        }
        for (const conflict of trace.conflicts) {
          if (conflict.winningClassName === className) {
            fragment.conflicts.set(conflictKey(conflict), conflict);
          }
        }
        const firstCandidate = composition.candidates[0]!;
        const existing = entries.get(className) ?? {
          module: moduleSource,
          utilities: new Set<string>(),
          line: module.origins?.[firstCandidate]?.line ?? 0,
          column: module.origins?.[firstCandidate]?.column ?? 0,
        };
        for (const candidate of composition.candidates) {
          existing.utilities.add(candidate);
        }
        entries.set(className, existing);
      }
    }
    for (const [className, candidates] of Object.entries(module.compositionCandidates ?? {})) {
      if (tracedSourceClasses.has(className)) {
        continue;
      }
      if (Object.hasOwn(module.composites ?? {}, className)) {
        continue;
      }
      const fragment = fragmentFor(className);
      const trace = traceComposition(
        candidates,
        (candidate) => recipeFor(candidate),
        (candidate) => classNamesForCandidate(candidate, module.id),
      );
      for (const candidate of candidates) {
        const sourceOrigin = module.origins?.[candidate];
        const contributor: CssxDebugContributor = {
          candidate,
          source: moduleSource,
          line: (sourceOrigin?.line ?? 0) + 1,
          column: (sourceOrigin?.column ?? 0) + 1,
        };
        addContributors(fragment, candidate, contributor);
        const atomCount = recipeFor(candidate)?.atoms.length ?? 0;
        for (let index = 0; index < atomCount; index++) {
          addDeclarations(
            fragment,
            candidate,
            classNamesForCandidate(candidate, module.id)[index] ?? className,
            index,
            recipeFor(candidate),
            trace.outcomeByAtom.get(`${candidate}\0${index}`)!,
          );
        }
      }
      for (const conflict of trace.conflicts) {
        fragment.conflicts.set(conflictKey(conflict), conflict);
      }
      const existing = entries.get(className) ?? {
        module: moduleSource,
        utilities: new Set<string>(),
        line: candidates[0] ? (module.origins?.[candidates[0]]?.line ?? 0) : 0,
        column: candidates[0] ? (module.origins?.[candidates[0]]?.column ?? 0) : 0,
      };
      for (const candidate of candidates) {
        existing.utilities.add(candidate);
      }
      entries.set(className, existing);
    }
    for (const className of module.atomicClasses ?? []) {
      if (!entries.has(className)) {
        entries.set(className, { module: moduleSource, utilities: new Set(), line: 0, column: 0 });
      }
      fragmentFor(className);
    }
  }

  const classNames = [...entries.keys()].sort();
  const classes = classNames.map((className) => {
    const entry = entries.get(className)!;
    return {
      className,
      module: entry.module,
      utilities: [...entry.utilities].sort(),
      line: entry.line + 1,
      column: entry.column + 1,
      selectorFound: selectorFound(css, className),
    };
  });
  const mappingConflicts = [...mappings]
    .filter(([, names]) => names.size > 1)
    .map(([utility]) => utility)
    .sort();
  return {
    version: 2,
    naming: { mode, reason },
    coordination: {
      mode: options.coordination ?? 'memory',
      ...(options.coordination === 'manifest' && options.manifestPath
        ? { manifestPath: normalizeSourceId(options.manifestPath, root) }
        : {}),
    },
    classes,
    serverClientMappings: {
      status:
        mappingConflicts.length > 0
          ? 'mismatch'
          : options.coordination === 'manifest'
            ? 'manifest-shared'
            : 'consistent-in-process',
      conflicts: mappingConflicts,
    },
    inspector: {
      version: 1,
      semantics: 'cssx-compiler-utility-conflicts',
      fragments: [...fragments]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([className, fragment]) => ({
          className,
          contributors: [...fragment.contributors.values()].sort(
            (left, right) =>
              left.source.localeCompare(right.source) ||
              left.line - right.line ||
              left.column - right.column ||
              left.candidate.localeCompare(right.candidate),
          ),
          declarations: [...fragment.declarations.values()],
          conflicts: [...fragment.conflicts.values()],
          selectorFound: selectorFound(css, className),
        })),
    },
  };
}

/** Applies the compiler's reverse utility-group reduction to one recorded composition. */
export function traceComposition(
  candidates: readonly string[],
  recipeFor: (candidate: string) => ReturnType<typeof describeUtilityRecipe> | undefined,
  classNamesFor: (candidate: string) => readonly string[],
): CompositionTrace {
  const records: Array<{
    candidate: string;
    className: string;
    atomIndex: number;
    scope: string;
    group: string;
    conflicts: readonly string[];
  }> = [];
  for (const candidate of candidates) {
    const recipe = recipeFor(candidate);
    if (!recipe) {
      continue;
    }
    const classNames = classNamesFor(candidate);
    const scope = classifyUtility(candidate)?.scope ?? 'base';
    recipe.writes.forEach((write, atomIndex) => {
      records.push({
        candidate,
        className: classNames[atomIndex] ?? classNames[0] ?? '',
        atomIndex,
        scope,
        group: write.group,
        conflicts: write.conflicts,
      });
    });
  }
  const blockers = new Map<string, Map<string, (typeof records)[number]>>();
  const outcomes = new Map<string, 'emitted' | 'superseded'>();
  const conflicts: CssxDebugConflict[] = [];
  for (let index = records.length - 1; index >= 0; index--) {
    const record = records[index]!;
    const byGroup = blockers.get(record.scope) ?? new Map<string, (typeof records)[number]>();
    blockers.set(record.scope, byGroup);
    const winner = byGroup.get(record.group);
    const atomKey = `${record.candidate}\0${record.atomIndex}`;
    if (winner) {
      outcomes.set(atomKey, 'superseded');
      conflicts.push({
        scope: record.scope,
        supersededGroup: record.group,
        supersededCandidate: record.candidate,
        supersededClassName: record.className,
        winningCandidate: winner.candidate,
        winningClassName: winner.className,
        winningGroup: winner.group,
        reason: 'later-cssx-utility-clears-group',
      });
      continue;
    }
    outcomes.set(atomKey, 'emitted');
    for (const group of record.conflicts) {
      if (!byGroup.has(group)) {
        byGroup.set(group, record);
      }
    }
  }
  return { conflicts, outcomeByAtom: outcomes };
}

/** Adds the resolved declaration atoms for one utility to a generated fragment. */
function addDeclarations(
  fragment: MutableFragment,
  candidate: string,
  className: string,
  atomIndex: number,
  recipe: ReturnType<typeof describeUtilityRecipe> | undefined,
  outcome: CssxDebugDeclaration['outcome'],
): void {
  const atom = recipe?.atoms[atomIndex];
  if (!recipe || !atom) {
    return;
  }
  const scope = classifyUtility(candidate)?.scope ?? 'base';
  const write = recipe.writes[atomIndex];
  for (const declaration of atom) {
    const item: CssxDebugDeclaration = {
      candidate,
      className,
      scope,
      group: declaration.semanticGroup ?? write!.group,
      property: declaration.property,
      value: declaration.value,
      outcome,
      ...(declaration.atRule ? { atRule: declaration.atRule } : {}),
      ...(declaration.selectorSuffix ? { selectorSuffix: declaration.selectorSuffix } : {}),
    };
    const key = [
      item.candidate,
      item.className,
      item.scope,
      item.group,
      item.property,
      item.value,
      item.outcome,
      item.atRule ?? '',
      item.selectorSuffix ?? '',
    ].join('\0');
    fragment.declarations.set(key, item);
  }
}

/** Checks whether emitted CSS contains a selector for a generated class. */
function selectorFound(css: string, className: string): boolean {
  return new RegExp(`\\.${escapeRegExp(className)}(?:[^A-Za-z0-9_-]|$)`).test(css);
}

/** Builds a stable identity for one source contributor. */
function contributorKey(contributor: CssxDebugContributor): string {
  return `${contributor.source}\0${contributor.line}\0${contributor.column}\0${contributor.candidate}`;
}

/** Builds a stable identity for a conflict decision. */
function conflictKey(conflict: CssxDebugConflict): string {
  return `${conflict.scope}\0${conflict.supersededCandidate}\0${conflict.winningCandidate}\0${conflict.supersededGroup}`;
}

/** Escapes a generated class name for literal selector matching. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
