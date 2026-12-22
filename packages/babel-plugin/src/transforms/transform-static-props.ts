import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';
import { composeCompiledStyles, composeSource } from '@cssxio/compiler';

import { resolveStyleArgument } from '../analysis/resolve-style-argument';
import { scopeClassName } from '../classes/class-name-build-scope';
import { markEmittedClassNames } from '../classes/mark-emitted-class-names';
import { stableCompositeName } from '../classes/stable-composite-name';
import type { CssxPluginOptions, FileState } from '../state/plugin-types';
import type { FoldedPropsCall } from './finalize-folded-props';

/** Context required to fold one statically resolvable CSSX props call. */
export interface TransformStaticPropsOptions {
  /** Babel path for the recognized props call. */
  readonly path: NodePath<import('@babel/types').CallExpression>;
  /** Babel node helpers. */
  readonly types: typeof babelTypes;
  /** Per-file compiler state. */
  readonly state: FileState;
  /** Plugin options for this source module. */
  readonly options: CssxPluginOptions;
  /** File identifier used to derive stable composite names. */
  readonly fileName: string;
  /** Folded calls queued for final source replacement. */
  readonly foldedProps: FoldedPropsCall[];
}

/**
 * Folds a props call when every argument is a known static compiled style form.
 *
 * @param options Call path, compiler state, and source metadata for this props call.
 * @param options.path Babel path for the recognized props call.
 * @param options.types Babel node helpers.
 * @param options.state Per-file compiler state.
 * @param options.options Plugin options for this source module.
 * @param options.fileName File identifier used to derive stable composite names.
 * @param options.foldedProps Folded calls queued for final source replacement.
 * @returns Nothing. Unsupported arguments leave the original runtime call unchanged.
 */
export function transformStaticProps({
  path,
  types,
  state,
  options,
  fileName,
  foldedProps,
}: TransformStaticPropsOptions): void {
  const styles = [];
  for (const argument of path.node.arguments) {
    if (types.isSpreadElement(argument)) {
      return;
    }
    const resolved = resolveStyleArgument(argument, types, state);
    if (resolved === undefined) {
      return;
    }
    if (resolved) {
      styles.push(...resolved);
    }
  }
  if (options.mode === 'development') {
    const className = composeSource(styles, state);
    markEmittedClassNames(className, state);
    foldedProps.push({ path, className });
    return;
  }
  const singleStyle = styles.length === 1 ? styles[0] : undefined;
  const composition = singleStyle ? undefined : composeCompiledStyles(styles, state.classNameAllocator);
  const compositeClassName = singleStyle
    ? undefined
    : options.stableClassNames
      ? scopeStableCompositeName(
          stableCompositeName(
            fileName,
            undefined,
            `props:${styles
              .map((style) => style.c)
              .sort()
              .join('\u0000')}`,
          ),
          options.buildId,
        )
      : composition!.compositeClassName;
  const className = singleStyle
    ? singleStyle.c
    : [compositeClassName, ...composition!.structuralClasses].filter(Boolean).join(' ');
  if (composition && compositeClassName) {
    state.composites.set(compositeClassName, composition.atomicClasses);
    const candidates = styles.flatMap((style) =>
      style.c.split(/\s+/).flatMap((className) => state.compositionCandidates?.get(className) ?? []),
    );
    state.compositionCandidates?.set(compositeClassName, [...new Set(candidates)]);
  }
  markEmittedClassNames(className, state);
  foldedProps.push({ path, className });
}

/** Appends the production build identifier to a source-addressed class. */
function scopeStableCompositeName(className: string, buildId: string | undefined): string {
  return buildId ? scopeClassName(className, buildId) : className;
}
