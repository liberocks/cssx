import type { NodePath } from '@babel/core';

import { diagnosticError } from '../state/diagnostic-error';

/**
 * Requires a create call to appear in a direct module statement.
 *
 * @param path Create call to validate.
 * @returns Nothing when the call is at module scope.
 */
export function assertModuleScope(
  path: NodePath<import('@babel/types').CallExpression>,
  apiName = 'cssx.create()',
): void {
  const statement = path.getStatementParent();
  const statementParent = statement?.parentPath;
  const isDirectProgramStatement = statementParent?.isProgram() || statementParent?.isExportNamedDeclaration();
  if (!isDirectProgramStatement) {
    throw diagnosticError(path, `${apiName} must be declared at module scope.`);
  }
}
