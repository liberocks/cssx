import { expect, it, vi } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { activate } from './activate.js';

it('registers language providers and stores their disposables', () => {
  const completionDisposable = { dispose: vi.fn() };
  const hoverDisposable = { dispose: vi.fn() };
  const colorDisposable = { dispose: vi.fn() };
  const editor = {
    languages: {
      registerCompletionItemProvider: vi.fn(() => completionDisposable),
      registerHoverProvider: vi.fn(() => hoverDisposable),
      registerColorProvider: vi.fn(() => colorDisposable),
      registerCodeActionsProvider: vi.fn(() => ({ dispose: vi.fn() })),
      createDiagnosticCollection: vi.fn(() => ({ dispose: vi.fn() })),
    },
    CodeActionKind: { QuickFix: 'quickfix' },
  };
  const subscriptions: unknown[] = [];

  activate({ subscriptions }, editor);

  expect(editor.languages.registerCompletionItemProvider).toHaveBeenCalledWith(
    ['javascript', 'typescript', 'javascriptreact', 'typescriptreact', 'html', 'astro', 'vue', 'svelte'],
    expect.objectContaining({ provideCompletionItems: expect.any(Function) }),
    ' ',
    ':',
    '-',
    '[',
    '/',
    "'",
    '"',
    '`',
  );
  expect(editor.languages.registerHoverProvider).toHaveBeenCalledWith(
    expect.arrayContaining(['vue', 'svelte']),
    expect.objectContaining({ provideHover: expect.any(Function) }),
  );
  expect(editor.languages.registerCodeActionsProvider).toHaveBeenCalledWith(
    expect.any(Array),
    expect.objectContaining({ provideCodeActions: expect.any(Function) }),
    { providedCodeActionKinds: ['quickfix'] },
  );
  expect(subscriptions).toHaveLength(7);
  expect(subscriptions).toContain(colorDisposable);
  expect(subscriptions).toContain(completionDisposable);
  expect(subscriptions).toContain(hoverDisposable);
});

it('updates the diagnostic collection as documents open, change, and close', async () => {
  const source = "import { sx } from '@cssxio/cssx'; sx('external-class');";
  const textDocument = {
    uri: 'file:///project/app.ts',
    getText: () => source,
    positionAt: (offset: number) => ({ line: 0, character: offset }),
  };
  type TestDocument = typeof textDocument;
  const subscriptions: unknown[] = [];
  const opened: ((value: TestDocument) => void)[] = [];
  const changed: ((event: { document: TestDocument }) => void)[] = [];
  const closed: ((value: TestDocument) => void)[] = [];
  const diagnosticCollection = { set: vi.fn(), delete: vi.fn(), dispose: vi.fn() };
  class Diagnostic {
    source?: string;

    constructor(
      readonly range: unknown,
      readonly message: string,
      readonly severity: number,
    ) {}
  }
  class Range {
    constructor(
      readonly start: unknown,
      readonly end: unknown,
    ) {}
  }
  const editor = {
    Diagnostic,
    DiagnosticSeverity: { Warning: 2 },
    Range,
    languages: {
      registerCompletionItemProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerHoverProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerColorProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerCodeActionsProvider: vi.fn(() => ({ dispose: vi.fn() })),
      createDiagnosticCollection: vi.fn(() => diagnosticCollection),
    },
    CodeActionKind: { QuickFix: 'quickfix' },
    workspace: {
      textDocuments: [textDocument],
      getConfiguration: () => ({ get: (_name: string, fallback: unknown) => fallback }),
      onDidOpenTextDocument: (listener: (value: TestDocument) => void) => (opened.push(listener), { dispose: vi.fn() }),
      onDidChangeTextDocument: (listener: (value: { document: TestDocument }) => void) => (
        changed.push(listener),
        { dispose: vi.fn() }
      ),
      onDidCloseTextDocument: (listener: (value: TestDocument) => void) => (
        closed.push(listener),
        { dispose: vi.fn() }
      ),
    },
  };

  activate({ subscriptions }, editor);
  await opened[0]!(textDocument);
  await changed[0]!({ document: textDocument });
  closed[0]!(textDocument);

  expect(diagnosticCollection.set).toHaveBeenCalledTimes(3);
  expect(diagnosticCollection.set).toHaveBeenCalledWith(textDocument.uri, [
    expect.objectContaining({ source: 'CSSX' }),
  ]);
  expect(diagnosticCollection.delete).toHaveBeenCalledWith(textDocument.uri);
  expect(subscriptions).toHaveLength(10);
});

it('handles project refreshes when no text documents are open', () => {
  const configurationListeners: ((event: { affectsConfiguration: () => boolean }) => void)[] = [];
  const editor = {
    CodeActionKind: { QuickFix: 'quickfix' },
    languages: {
      registerCompletionItemProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerHoverProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerColorProvider: vi.fn(() => ({ dispose: vi.fn() })),
      registerCodeActionsProvider: vi.fn(() => ({ dispose: vi.fn() })),
      createDiagnosticCollection: vi.fn(() => ({ set: vi.fn(), delete: vi.fn(), dispose: vi.fn() })),
    },
    workspace: {
      workspaceFolders: [],
      getConfiguration: () => ({ get: (_name: string, fallback: unknown) => fallback }),
      onDidChangeConfiguration: (listener: (event: { affectsConfiguration: () => boolean }) => void) => (
        configurationListeners.push(listener),
        { dispose: vi.fn() }
      ),
    },
  };

  activate({ subscriptions: [] }, editor);
  configurationListeners[0]?.({ affectsConfiguration: () => true });
});
