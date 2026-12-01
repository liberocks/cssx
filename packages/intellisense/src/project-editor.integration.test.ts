import { expect, it, vi } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { activate } from './activate.js';

function uri(path: string) {
  return { path, fsPath: path, scheme: 'file', toString: () => `file://${path}` };
}

function sourceDocument(path: string, text: string) {
  return {
    uri: uri(path),
    getText: () => text,
    offsetAt: ({ character }: { line: number; character: number }) => character,
    positionAt: (offset: number) => ({ line: 0, character: offset }),
  };
}

function createEditor() {
  const roots = [
    { name: 'store', uri: uri('/workspace/store') },
    { name: 'admin', uri: uri('/workspace/admin') },
  ];
  const documents = [
    sourceDocument('/workspace/store/src/page.tsx', "import { sx } from '@cssxio/cssx'; sx('brand-text local-only');"),
    sourceDocument('/workspace/admin/src/page.tsx', "import { sx } from '@cssxio/cssx'; sx('brand-text local-only');"),
  ];
  const settings = new Map<string, Record<string, unknown>>(
    roots.map((root) => [root.uri.toString(), { themeFile: 'styles/theme.css' }]),
  );
  const fileContents = new Map([
    [
      '/workspace/store/styles/theme.css',
      '@theme { --color-brand: red; } @utility brand-text { color: var(--color-brand); }',
    ],
    [
      '/workspace/admin/styles/theme.css',
      '@theme { --color-brand: blue; } @utility brand-text { color: var(--color-brand); }',
    ],
  ]);
  const watchers: {
    base: string;
    change: Array<() => void>;
    dispose: ReturnType<typeof vi.fn>;
  }[] = [];
  const diagnosticCollections: Array<{ set: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> }> = [];
  const completionProviders: Array<{ provideCompletionItems: (...args: any[]) => any }> = [];
  const hoverProviders: Array<{ provideHover: (...args: any[]) => any }> = [];

  class Range {
    constructor(
      readonly start: unknown,
      readonly end: unknown,
    ) {}
  }
  class RelativePattern {
    constructor(
      readonly base: { uri: { toString: () => string } },
      readonly pattern: string,
    ) {}
  }
  class CompletionItem {
    detail?: string;
    documentation?: unknown;
    insertText?: string;
    range?: unknown;

    constructor(
      readonly label: string,
      readonly kind: string,
    ) {}
  }
  class MarkdownString {
    constructor(readonly value: string) {}
  }
  class Hover {
    constructor(
      readonly contents: unknown,
      readonly range: unknown,
    ) {}
  }
  class Diagnostic {
    source?: string;
    code?: string;

    constructor(
      readonly range: unknown,
      readonly message: string,
      readonly severity: number,
    ) {}
  }

  const editor = {
    CodeActionKind: { QuickFix: 'quickfix' },
    CompletionItem,
    CompletionItemKind: { Color: 'color', Keyword: 'keyword', Value: 'value' },
    Diagnostic,
    DiagnosticSeverity: { Error: 1, Warning: 2 },
    Hover,
    MarkdownString,
    Range,
    RelativePattern,
    Uri: {
      joinPath: (base: { path: string }, ...segments: string[]) => uri(`${base.path}/${segments.join('/')}`),
    },
    languages: {
      registerCompletionItemProvider: (_selector: unknown, provider: (typeof completionProviders)[number]) => (
        completionProviders.push(provider),
        { dispose: vi.fn() }
      ),
      registerHoverProvider: (_selector: unknown, provider: (typeof hoverProviders)[number]) => (
        hoverProviders.push(provider),
        { dispose: vi.fn() }
      ),
      registerColorProvider: () => ({ dispose: vi.fn() }),
      registerCodeActionsProvider: () => ({ dispose: vi.fn() }),
      createDiagnosticCollection: () => {
        const collection = { set: vi.fn(), delete: vi.fn() };
        diagnosticCollections.push(collection);
        return collection;
      },
    },
    workspace: {
      textDocuments: documents,
      workspaceFolders: roots,
      getWorkspaceFolder: (documentUri: { path: string }) =>
        roots.find((root) => documentUri.path.startsWith(`${root.uri.path}/`)),
      getConfiguration: (_section: string, scope: { toString: () => string }) => ({
        get: (name: string, fallback: unknown) => settings.get(scope.toString())?.[name] ?? fallback,
      }),
      fs: {
        readFile: async (fileUri: { path: string }) => {
          const content = fileContents.get(fileUri.path);
          if (content === undefined) {
            throw new Error(`missing ${fileUri.path}`);
          }
          return new TextEncoder().encode(content);
        },
      },
      createFileSystemWatcher: (pattern: InstanceType<typeof RelativePattern>) => {
        const watcher = { base: pattern.base.uri.toString(), change: [] as Array<() => void>, dispose: vi.fn() };
        watchers.push(watcher);
        return {
          onDidCreate: (listener: () => void) => (watcher.change.push(listener), { dispose: vi.fn() }),
          onDidChange: (listener: () => void) => (watcher.change.push(listener), { dispose: vi.fn() }),
          onDidDelete: (listener: () => void) => (watcher.change.push(listener), { dispose: vi.fn() }),
          dispose: watcher.dispose,
        };
      },
    },
  };
  return {
    completionProviders,
    diagnosticCollections,
    documents,
    editor,
    fileContents,
    hoverProviders,
    roots,
    settings,
    watchers,
  };
}

async function flushDiagnostics() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

it('integrates project completion, declarations, diagnostics, and file refresh across two roots', async () => {
  const setup = createEditor();
  activate({ subscriptions: [] }, setup.editor);
  const [storeDocument, adminDocument] = setup.documents;
  const diagnostics = setup.diagnosticCollections[0]!;
  const storePosition = storeDocument!.positionAt(storeDocument!.getText().indexOf('local-only') + 5);
  const adminPosition = adminDocument!.positionAt(adminDocument!.getText().indexOf('local-only') + 5);

  await setup.completionProviders[0]!.provideCompletionItems(storeDocument, storePosition);
  await setup.completionProviders[0]!.provideCompletionItems(adminDocument, adminPosition);
  await flushDiagnostics();
  expect(diagnostics.set).toHaveBeenCalledWith(storeDocument!.uri, [expect.objectContaining({ source: 'CSSX' })]);
  expect(diagnostics.set).toHaveBeenCalledWith(adminDocument!.uri, [expect.objectContaining({ source: 'CSSX' })]);

  const storeTheme = setup.fileContents.get('/workspace/store/styles/theme.css')!;
  setup.fileContents.set('/workspace/store/styles/theme.css', `${storeTheme} @utility local-only { display: block; }`);
  const storeWatcher = setup.watchers.find((watcher) => watcher.base === 'file:///workspace/store')!;
  storeWatcher.change[1]!();

  const storeItems = await setup.completionProviders[0]!.provideCompletionItems(
    storeDocument,
    storeDocument!.positionAt(storeDocument!.getText().indexOf('local-only') + 5),
  );
  const adminItems = await setup.completionProviders[0]!.provideCompletionItems(
    adminDocument,
    adminDocument!.positionAt(adminDocument!.getText().indexOf('local-only') + 5),
  );
  await flushDiagnostics();

  expect(storeItems).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'local-only' })]));
  expect(adminItems).toEqual(expect.not.arrayContaining([expect.objectContaining({ label: 'local-only' })]));
  const lastCallFor = (documentUri: unknown) =>
    diagnostics.set.mock.calls.filter(([candidateUri]) => candidateUri === documentUri).at(-1);
  expect(lastCallFor(storeDocument!.uri)).toEqual([storeDocument!.uri, []]);
  expect(lastCallFor(adminDocument!.uri)?.[1]).toHaveLength(1);

  const storeHover = await setup.hoverProviders[0]!.provideHover(
    storeDocument,
    storeDocument!.positionAt(storeDocument!.getText().indexOf('brand-text') + 4),
  );
  const adminHover = await setup.hoverProviders[0]!.provideHover(
    adminDocument,
    adminDocument!.positionAt(adminDocument!.getText().indexOf('brand-text') + 4),
  );
  expect((storeHover?.contents as { value: string }).value).toContain('`color`: `red`');
  expect((adminHover?.contents as { value: string }).value).toContain('`color`: `blue`');
});

it('applies identical policy semantics with exceptions scoped to one workspace file', async () => {
  const setup = createEditor();
  const storeRoot = setup.roots[0]!.uri.toString();
  const adminRoot = setup.roots[1]!.uri.toString();
  const policy = { rules: { arbitraryColors: 'error' } };
  setup.settings.set(storeRoot, {
    themeFile: 'styles/theme.css',
    policy: {
      ...policy,
      exceptions: [
        {
          ruleId: 'cssx/arbitrary-colors',
          candidate: 'bg-[#ff0000]',
          source: 'src/policy.tsx',
          reason: 'One legacy migration exception.',
        },
      ],
    },
  });
  setup.settings.set(adminRoot, { themeFile: 'styles/theme.css', policy });
  const storePolicyDocument = sourceDocument(
    '/workspace/store/src/policy.tsx',
    "import { sx } from '@cssxio/cssx'; sx('bg-[#ff0000]');",
  );
  const adminPolicyDocument = sourceDocument(
    '/workspace/admin/src/policy.tsx',
    "import { sx } from '@cssxio/cssx'; sx('bg-[#ff0000]');",
  );
  setup.documents.push(storePolicyDocument, adminPolicyDocument);

  activate({ subscriptions: [] }, setup.editor);
  await flushDiagnostics();
  const collection = setup.diagnosticCollections[0]!;
  const lastCallFor = (documentUri: unknown) =>
    collection.set.mock.calls.filter(([candidateUri]) => candidateUri === documentUri).at(-1);

  expect(lastCallFor(storePolicyDocument.uri)?.[1]).toEqual([]);
  expect(lastCallFor(adminPolicyDocument.uri)?.[1]).toMatchObject([
    { code: 'cssx/arbitrary-colors', severity: 1, source: 'CSSX' },
  ]);
});
