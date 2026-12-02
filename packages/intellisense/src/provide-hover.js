'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Utility help-text lookup. */
const { documentation } = require('./catalog');
/** CSSX string detector. */
const { cssxTokenAt } = require('./is-cssx-string');
/** Project theme declarations resolved by the compiler. */
const { describeProjectCandidate } = require('./project-resolver');

/**
 * Produces documentation hover content at the current editor position.
 *
 * @param {typeof import('vscode')} editor - The editor API.
 * @param {import('vscode').TextDocument} document - The open editor document.
 * @param {import('vscode').Position} position - The hover cursor position.
 * @returns {import('vscode').Hover | undefined} Hover content when a known CSSX utility is under the cursor.
 */
function provideHover(editor, document, position, project) {
  const current = cssxTokenAt(document, position, editor);
  if (!current) {
    return undefined;
  }
  const resolved = project ? describeProjectCandidate(current.completeToken, project) : undefined;
  const detail = resolved
    ? formatResolvedDeclarations(current.completeToken, resolved)
    : documentation(current.completeToken);
  return detail ? new editor.Hover(new editor.MarkdownString(detail), current.range) : undefined;
}

/** Formats compiler declarations and token references for an editor hover. */
function formatResolvedDeclarations(candidate, resolved) {
  if (resolved.declarations.length === 0) {
    return documentation(candidate);
  }
  const declarations = resolved.declarations.map(({ property, value }) => `- \`${property}\`: \`${value}\``);
  const tokens =
    resolved.tokenReferences.length > 0
      ? `\n\nTheme tokens: ${resolved.tokenReferences.map((token) => `\`${token}\``).join(', ')}.`
      : '';
  return `**${candidate}**\n\n${declarations.join('\n')}${tokens}`;
}

module.exports = { formatResolvedDeclarations, provideHover };
