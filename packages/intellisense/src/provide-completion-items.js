'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Completion catalog lookup. */
const { entries } = require('./catalog');
/** Completion item factory. */
const { createCompletionItem } = require('./create-completion-item');
/** CSSX string detector. */
const { cssxTokenAt } = require('./is-cssx-string');
/** Shared bracket, parenthesis, quote, and escape aware candidate scanner. */
const { lastTopLevelSeparator } = require('./candidate-syntax');
/** Project theme entries accepted by the compiler resolver. */
const { projectEntries } = require('./project-resolver');

/**
 * Produces utility completions at the current editor position.
 *
 * @param {typeof import('vscode')} editor - The editor API.
 * @param {import('vscode').TextDocument} document - The open editor document.
 * @param {import('vscode').Position} position - The completion cursor position.
 * @returns {import('vscode').CompletionItem[] | undefined} Completion items when the cursor is eligible.
 */
function provideCompletionItems(editor, document, position, project) {
  if (!editor.workspace.getConfiguration('cssxIntelliSense', document.uri).get('suggestions', true)) {
    return undefined;
  }
  const current = cssxTokenAt(document, position, editor);
  if (!current) {
    return undefined;
  }

  const separatorIndex = lastTopLevelSeparator(current.token, ':');
  const variantPrefix = separatorIndex === -1 ? '' : current.token.slice(0, separatorIndex + 1);
  const utilityPrefix = current.token.slice(variantPrefix.length);
  const sourcePrefixEnd =
    separatorIndex === -1 ? current.start : current.sourceOffsets[current.logicalStart + separatorIndex + 1];
  const rawVariantPrefix = current.rawToken.slice(0, sourcePrefixEnd - current.start);
  const matchingEntries = project ? projectEntries(utilityPrefix, project) : entries(utilityPrefix);
  return matchingEntries.map((entry) =>
    createCompletionItem(editor, current.range, variantPrefix, entry, rawVariantPrefix),
  );
}

module.exports = { provideCompletionItems };
