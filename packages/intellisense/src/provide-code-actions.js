'use strict';
/** Builds a source edit for a CSSX utility suggestion. */
function provideCodeActions(editor, document, context) {
  const actions = [];
  for (const diagnostic of context.diagnostics ?? []) {
    if (diagnostic.source !== 'CSSX' || diagnostic.code !== 'cssx-unknown-utility') {
      continue;
    }
    const replacement = parseSuggestedCandidate(diagnostic.message);
    if (!replacement) {
      continue;
    }
    const action = new editor.CodeAction(`Replace with ${replacement}`, editor.CodeActionKind.QuickFix);
    const edit = new editor.WorkspaceEdit();
    edit.replace(document.uri, diagnostic.range, replacement);
    action.edit = edit;
    action.diagnostics = [diagnostic];
    action.isPreferred = true;
    actions.push(action);
  }
  return actions;
}

/** Parses the JSON-quoted candidate carried by an unknown-utility diagnostic. */
function parseSuggestedCandidate(message) {
  const literal = /Did you mean ("(?:\\.|[^"\\])+")\?/.exec(message)?.[1];
  if (!literal) {
    return undefined;
  }
  try {
    return JSON.parse(literal);
  } catch {
    return undefined;
  }
}

module.exports = { parseSuggestedCandidate, provideCodeActions };
