'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Finds CSSX string utilities and their source ranges. */
const { cssxTokens } = require('./is-cssx-string');
/** Checks the compiler-generated built-in utility catalog. */
const { isKnownUtilityForDiagnostics } = require('./catalog-documentation');
/** Compiler-backed project validation and typo suggestions. */
const { resolveProjectCandidate, suggestProjectCandidate } = require('./project-resolver');

/**
 * Produces warnings for sx() tokens not listed in the built-in utility catalog.
 *
 * @param {typeof import('vscode')} editor - The editor API.
 * @param {import('vscode').TextDocument} document - The open source document.
 * @returns {import('vscode').Diagnostic[]} Warnings for unexpected utility tokens.
 */
function provideDiagnostics(editor, document, project) {
  if (project?.error) {
    const start = document.positionAt(0);
    const diagnostic = new editor.Diagnostic(
      new editor.Range(start, start),
      `CSSX could not load this project's theme: ${project.error}`,
      editor.DiagnosticSeverity.Error,
    );
    diagnostic.source = 'CSSX';
    diagnostic.code = 'cssx-theme-error';
    return [diagnostic];
  }
  return cssxTokens(document, editor)
    .filter(({ isSxCall, token }) => {
      if (!isSxCall) {
        return false;
      }
      return project ? !resolveProjectCandidate(token, project).valid : !isKnownUtilityForDiagnostics(token);
    })
    .map(({ range, token }) => {
      const candidateSuggestion = project ? suggestProjectCandidate(token, project) : undefined;
      const suggestion =
        candidateSuggestion && /^[a-z\d_:/!-]+$/i.test(candidateSuggestion) ? candidateSuggestion : undefined;
      const message = project
        ? `CSSX cannot compile "${token}" for this project's theme.${suggestion ? ` Did you mean ${JSON.stringify(suggestion)}?` : ''}`
        : `CSSX does not list "${token}" in its built-in utility catalog. It will pass through without CSS; check its spelling or active theme.`;
      const diagnostic = new editor.Diagnostic(range, message, editor.DiagnosticSeverity.Warning);
      diagnostic.source = 'CSSX';
      if (suggestion) {
        diagnostic.code = 'cssx-unknown-utility';
      }
      return diagnostic;
    });
}

module.exports = { provideDiagnostics };
