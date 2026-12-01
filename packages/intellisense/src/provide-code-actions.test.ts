import { expect, it, vi } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { provideCodeActions } from './provide-code-actions.js';

it('replaces only an explicit CSSX diagnostic range with the suggested candidate', () => {
  class CodeAction {
    diagnostics?: unknown[];
    edit?: unknown;
    isPreferred?: boolean;

    constructor(
      readonly title: string,
      readonly kind: string,
    ) {}
  }
  class WorkspaceEdit {
    replace = vi.fn();
  }
  const editor = { CodeAction, CodeActionKind: { QuickFix: 'quickfix' }, WorkspaceEdit };
  const document = { uri: 'file:///shop/src/page.tsx' };
  const diagnostic = {
    code: 'cssx-unknown-utility',
    message: 'CSSX cannot compile "text-smm". Did you mean "text-sm"?',
    range: { start: 1, end: 2 },
    source: 'CSSX',
  };
  const unrelated = { ...diagnostic, code: 'cssx-theme-error' };

  const actions = provideCodeActions(editor, document, { diagnostics: [diagnostic, unrelated] });

  expect(actions).toHaveLength(1);
  expect(actions[0]).toMatchObject({
    title: 'Replace with text-sm',
    kind: 'quickfix',
    diagnostics: [diagnostic],
    isPreferred: true,
  });
  expect((actions[0]?.edit as InstanceType<typeof WorkspaceEdit>).replace).toHaveBeenCalledWith(
    document.uri,
    diagnostic.range,
    'text-sm',
  );
});

it('ignores malformed suggestion messages and missing diagnostics', () => {
  class CodeAction {}
  class WorkspaceEdit {}
  const editor = { CodeAction, CodeActionKind: { QuickFix: 'quickfix' }, WorkspaceEdit };

  expect(provideCodeActions(editor, { uri: 'file:///x.ts' }, { diagnostics: [] })).toEqual([]);
  expect(provideCodeActions(editor, { uri: 'file:///x.ts' }, {})).toEqual([]);
  expect(
    provideCodeActions(
      editor,
      { uri: 'file:///x.ts' },
      {
        diagnostics: [
          { code: 'cssx-unknown-utility', message: 'Did you mean not-json?', source: 'CSSX' },
          {
            code: 'cssx-unknown-utility',
            message: String.raw`Did you mean "text-\q"?`,
            source: 'CSSX',
          },
        ],
      },
    ),
  ).toEqual([]);
});
