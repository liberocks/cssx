import type { NodePath } from '@babel/core';
import type * as babelTypes from '@babel/types';

import { isCssxApiCall } from './is-cssx-api-call';

/** Checks whether a call invokes the CSSX variants recipe API. */
export function isVariantsCall(
  path: NodePath<import('@babel/types').CallExpression>,
  types: typeof babelTypes,
  importSource: string,
): boolean {
  return isCssxApiCall(path, types, importSource, 'variants');
}
