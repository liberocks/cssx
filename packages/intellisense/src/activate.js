'use strict';
/* eslint-disable @typescript-eslint/no-require-imports */

/** Completion callback. */
const { provideCompletionItems } = require('./provide-completion-items');
/** Hover callback. */
const { provideHover } = require('./provide-hover');
/** Source color callbacks. */
const { provideColorPresentations, provideDocumentColors } = require('./provide-color');
/** Editor API loader. */
const { loadEditorApi } = require('./load-editor-api');
/** Source diagnostics for unexpected sx() utilities. */
const { provideDiagnostics } = require('./provide-diagnostics');
/** Exact typo quick fixes for CSSX diagnostics. */
const { provideCodeActions } = require('./provide-code-actions');
/** Per-workspace compiler theme snapshots and file watchers. */
const { createProjectContextManager, folderKey } = require('./project-context-manager');

/** Lists source languages that can contain CSSX utility strings. */
const LANGUAGE_SELECTOR = [
  'javascript',
  'typescript',
  'javascriptreact',
  'typescriptreact',
  'html',
  'astro',
  'vue',
  'svelte',
];

/**
 * Starts CSSX editor support.
 *
 * @param {import('vscode').ExtensionContext} context - The editor extension context.
 * @param {typeof import('vscode')} [editor] - The editor API used to register providers.
 * @returns {void} Nothing.
 */
function activate(context, editor = loadEditorApi()) {
  const color = editor.languages.registerColorProvider(LANGUAGE_SELECTOR, {
    provideDocumentColors: provideDocumentColors.bind(null, editor),
    provideColorPresentations: provideColorPresentations.bind(null, editor),
  });
  const diagnostics = editor.languages.createDiagnosticCollection('cssx');
  const projectContext = createProjectContextManager(editor);
  projectContext.start();
  const updateDiagnostics = (document) => {
    return projectContext.resolve(document).then((project) => {
      diagnostics.set(document.uri, provideDiagnostics(editor, document, project));
    });
  };
  const projectChanged = projectContext.onDidChange((key) => {
    for (const document of editor.workspace?.textDocuments ?? []) {
      if (folderKey(editor.workspace.getWorkspaceFolder?.(document.uri)) === key) {
        updateDiagnostics(document);
      }
    }
  });
  const projectCompletion = {
    provideCompletionItems: async (document, position) =>
      provideCompletionItems(editor, document, position, await projectContext.resolve(document)),
  };
  const projectHover = {
    provideHover: async (document, position) =>
      provideHover(editor, document, position, await projectContext.resolve(document)),
  };
  for (const document of editor.workspace?.textDocuments ?? []) {
    updateDiagnostics(document);
  }
  const provider = editor.languages.registerCompletionItemProvider(
    LANGUAGE_SELECTOR,
    projectCompletion,
    ' ',
    ':',
    '-',
    '[',
    '/',
    "'",
    '"',
    '`',
  );
  const hover = editor.languages.registerHoverProvider(LANGUAGE_SELECTOR, projectHover);
  const codeActionProvider = editor.languages.registerCodeActionsProvider(
    LANGUAGE_SELECTOR,
    { provideCodeActions: provideCodeActions.bind(null, editor) },
    { providedCodeActionKinds: [editor.CodeActionKind.QuickFix] },
  );
  const updateOpenDiagnostics = (document) => updateDiagnostics(document);
  const opened = editor.workspace?.onDidOpenTextDocument?.(updateOpenDiagnostics);
  const changed = editor.workspace?.onDidChangeTextDocument?.(({ document }) => updateDiagnostics(document));
  const closed = editor.workspace?.onDidCloseTextDocument?.((document) => diagnostics.delete(document.uri));
  context.subscriptions.push(
    ...[
      color,
      diagnostics,
      projectContext,
      projectChanged,
      provider,
      hover,
      codeActionProvider,
      opened,
      changed,
      closed,
    ].filter(Boolean),
  );
}

module.exports = { activate };
