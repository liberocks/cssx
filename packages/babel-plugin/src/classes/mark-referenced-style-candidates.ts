import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';

import { memberPropertyName } from '../analysis/member-property-name';
import type { FileState } from '../state/plugin-types';
import { markAllCandidates } from './mark-all-candidates';
import { markAllFallbackClasses } from './mark-all-fallback-classes';
import { markAllStyleClasses } from './mark-all-style-classes';
import { markEmittedClassNames } from './mark-emitted-class-names';
import { markFallbackClasses } from './mark-fallback-classes';
import { markStyleClass } from './mark-style-class';
import { markStyleKeyCandidates } from './mark-style-key-candidates';

/**
 * Marks candidates reachable from references to locally compiled `create()` style maps.
 *
 * Static dot access keeps one key. Dynamic access and non-member references keep every key.
 *
 * @param program Program whose style bindings are inspected.
 * @param types Babel node helpers.
 * @param state Per-file compiler state.
 * @returns Nothing after updating reachability metadata.
 */
export function markReferencedStyleCandidates(
  program: NodePath<babelTypes.Program>,
  types: typeof babelTypes,
  state: FileState,
): void {
  for (const [styleName, candidatesByKey] of state.styleCandidates) {
    const binding = program.scope.getBinding(styleName);
    for (const reference of binding!.referencePaths) {
      const parent = reference.parentPath;
      if (!parent?.isMemberExpression() || parent.node.object !== reference.node) {
        markAllCandidates(state, candidatesByKey);
        markAllStyleClasses(state, styleName);
        markAllFallbackClasses(state, styleName);
        continue;
      }
      const key = memberPropertyName(parent.node, types);
      if (key === null) {
        markAllCandidates(state, candidatesByKey);
        markAllStyleClasses(state, styleName);
        markAllFallbackClasses(state, styleName);
      } else {
        markStyleKeyCandidates(state, candidatesByKey, key);
        markStyleClass(state, styleName, key);
        markFallbackClasses(state, styleName, key);
      }
    }
  }

  for (const [recipeName, recipe] of state.variantRecipes) {
    const binding = program.scope.getBinding(recipeName);
    const isExported =
      binding?.path.isVariableDeclarator() && binding.path.parentPath?.parentPath?.isExportNamedDeclaration();
    if (!binding || (binding.referencePaths.length === 0 && !isExported)) {
      continue;
    }
    for (const candidate of recipe.candidates) {
      state.liveCandidates.add(candidate);
    }
    for (const className of recipe.classNames) {
      markEmittedClassNames(className, state);
    }
  }
}
