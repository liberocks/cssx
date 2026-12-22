import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';
import { compileStyleRecords } from '@cssxio/compiler';
import type { CompiledStyleRecordMap } from '@cssxio/compiler';

import { readVariantRecipe } from '../analysis/read-variant-recipe';
import { markEmittedClassNames } from '../classes/mark-emitted-class-names';
import { nextStableCompositeOrdinal } from '../classes/stable-composite-name';
import { withStableCompositeNames } from '../classes/with-stable-composite-names';
import { diagnosticError } from '../state/diagnostic-error';
import type { CssxPluginOptions, FileState } from '../state/plugin-types';
import { recordCandidateOrigin } from '../state/state-helpers';

/** Context required to compile and replace one variants() recipe declaration. */
export interface TransformVariantsCallOptions {
  /** Babel path for the recognized variants() call. */
  readonly path: NodePath<import('@babel/types').CallExpression>;
  /** Babel node builders. */
  readonly types: typeof babelTypes;
  /** Per-file compiler state. */
  readonly state: FileState;
  /** Plugin options for this source module. */
  readonly options: CssxPluginOptions;
  /** Canonical file identifier for stable generated class names. */
  readonly fileName: string;
}

/** Compiles static recipe branches once and replaces utility strings with reusable style records. */
export function transformVariantsCall({ path, types, state, options, fileName }: TransformVariantsCallOptions): void {
  const parsed = readVariantRecipe(path, types, (range) => state.cssRanges.push(range));
  let compiled: CompiledStyleRecordMap;
  try {
    compiled = compileStyleRecords(parsed.styles, {
      theme: options.theme,
      sourceClassNames: options.mode === 'development',
      classNameAllocator: state.classNameAllocator,
      reusabilityBudget: options.reusabilityBudget,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to compile CSSX variant recipe styles.';
    throw diagnosticError(path, message);
  }

  const parent = path.parentPath;
  if (options.stableClassNames) {
    const anchor =
      parent.isVariableDeclarator() && types.isIdentifier(parent.node.id)
        ? `map:${parent.node.id.name}`
        : options.stableClassNameStrategy === 'module-order'
          ? `variants:${nextStableCompositeOrdinal(state)}`
          : `variants:${path.node.loc?.start.line ?? 0}:${path.node.loc?.start.column ?? 0}`;
    compiled = withStableCompositeNames(compiled, fileName, anchor);
  }

  for (const [candidate, className] of Object.entries(compiled.classes)) {
    state.classes.set(candidate, className);
    recordCandidateOrigin(state, candidate, path.node.loc?.start);
  }
  for (const [className, atomicClasses] of Object.entries(compiled.composites)) {
    state.composites.set(className, atomicClasses);
  }
  for (const [styleKey, className] of Object.entries(compiled.classNames)) {
    for (const generatedClass of className.split(/\s+/).filter(Boolean)) {
      state.compositionCandidates.set(generatedClass, compiled.candidates[styleKey]!);
    }
  }

  /** Resolves a parsed style key to the compiled object expected by variants(). */
  function compiledStyle(key: string): import('@cssxio/compiler').CompiledStyle {
    return compiled.styles[key]!;
  }

  const runtimeVariants: Record<
    string,
    Record<string, import('@cssxio/compiler').CompiledStyle | null>
  > = Object.create(null) as Record<string, Record<string, import('@cssxio/compiler').CompiledStyle | null>>;
  for (const [axis, values] of Object.entries(parsed.variants)) {
    const runtimeValues: Record<string, import('@cssxio/compiler').CompiledStyle | null> = Object.create(
      null,
    ) as Record<string, import('@cssxio/compiler').CompiledStyle | null>;
    for (const [value, key] of Object.entries(values)) {
      runtimeValues[value] = key === null ? null : compiledStyle(key);
    }
    runtimeVariants[axis] = runtimeValues;
  }

  const runtimeConfig = {
    ...(parsed.base ? { base: compiledStyle(parsed.base) } : {}),
    variants: runtimeVariants,
    defaultVariants: parsed.defaultVariants,
    compoundVariants: parsed.compoundVariants.map((compound) => ({
      ...compound.conditions,
      ...(compound.class ? { class: compiledStyle(compound.class) } : {}),
      ...(compound.className ? { className: compiledStyle(compound.className) } : {}),
    })),
  };
  const runtimeConfigNode = types.valueToNode(runtimeConfig) as import('@babel/types').Expression;
  path.node.arguments = [runtimeConfigNode];

  const recipeName = parent.isVariableDeclarator() && types.isIdentifier(parent.node.id) ? parent.node.id.name : null;
  if (recipeName) {
    state.variantRecipes.set(recipeName, {
      candidates: Object.values(compiled.candidates).flat(),
      classNames: Object.values(compiled.classNames),
    });
    return;
  }

  for (const candidates of Object.values(compiled.candidates)) {
    for (const candidate of candidates) {
      state.liveCandidates.add(candidate);
    }
  }
  for (const className of Object.values(compiled.classNames)) {
    markEmittedClassNames(className, state);
  }
}
