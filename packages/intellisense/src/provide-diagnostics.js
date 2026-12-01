'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Finds CSSX string utilities and their source ranges. */
const { cssxTokens } = require('./is-cssx-string');
/** Checks the compiler-generated built-in utility catalog. */
const { isKnownUtilityForDiagnostics } = require('./catalog-documentation');
/** Compiler-backed project validation and typo suggestions. */
const { evaluateProjectPolicy, resolveProjectCandidate, suggestProjectCandidate } = require('./project-resolver');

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
  const tokens = cssxTokens(document, editor);
  const diagnostics = [];
  if (project?.policyError) {
    const start = document.positionAt(0);
    const diagnostic = new editor.Diagnostic(
      new editor.Range(start, start),
      `CSSX policy configuration is invalid: ${project.policyError}`,
      editor.DiagnosticSeverity.Error,
    );
    diagnostic.source = 'CSSX';
    diagnostic.code = 'cssx-policy-config';
    diagnostics.push(diagnostic);
  }
  const policyTokens = tokens.filter(({ isSxCall }) => isSxCall);
  const source = workspaceRelativeSource(document.uri?.path, project?.rootPath);
  const policyReport = evaluateProjectPolicy(
    policyTokens.map(({ token, range }) => ({
      candidate: token,
      location: {
        ...(source ? { source } : {}),
        line: range.start.line,
        column: range.start.character,
        endLine: range.end.line,
        endColumn: range.end.character,
      },
    })),
    project,
  );
  for (const finding of policyReport?.diagnostics ?? []) {
    const token = policyTokens.find(
      ({ range, token: candidate }) =>
        candidate === finding.candidate &&
        range.start.line === finding.location?.line &&
        range.start.character === finding.location?.column,
    );
    const range = diagnosticRange(editor, document, token);
    const severity = finding.severity === 'error' ? editor.DiagnosticSeverity.Error : editor.DiagnosticSeverity.Warning;
    const diagnostic = new editor.Diagnostic(range, finding.message, severity);
    diagnostic.source = 'CSSX';
    diagnostic.code = finding.ruleId;
    diagnostics.push(diagnostic);
  }

  diagnostics.push(
    ...tokens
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
      }),
  );
  return diagnostics;
}

/** Uses a matched token range or falls back to the start of the source document. */
function diagnosticRange(editor, document, token) {
  const start = document.positionAt(0);
  return token?.range ?? new editor.Range(start, start);
}

/** Returns an exact project-relative path so policy exceptions cannot match another workspace. */
function workspaceRelativeSource(source, root) {
  if (typeof source !== 'string' || typeof root !== 'string') {
    return undefined;
  }
  const normalizedSource = source.replaceAll('\\', '/');
  const normalizedRoot = root.replaceAll('\\', '/').replace(/\/$/, '');
  if (!normalizedSource.startsWith(`${normalizedRoot}/`)) {
    return undefined;
  }
  return normalizedSource.slice(normalizedRoot.length + 1);
}

module.exports = { diagnosticRange, provideDiagnostics };
