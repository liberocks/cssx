import { expect, it } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { createProjectSnapshot } from './project-resolver.js';
// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { diagnosticRange, provideDiagnostics } from './provide-diagnostics.js';

function createEditor() {
  return {
    DiagnosticSeverity: { Error: 1, Warning: 2 },
    Diagnostic: class Diagnostic {
      source?: string;

      constructor(
        readonly range: unknown,
        readonly message: string,
        readonly severity: number,
      ) {}
    },
    Range: class Range {
      constructor(
        readonly start: unknown,
        readonly end: unknown,
      ) {}
    },
    workspace: { getConfiguration: () => ({ get: (_name: string, fallback: unknown) => fallback }) },
  };
}

function createDocument(text: string, path = '/workspace/app/src/Card.tsx') {
  return {
    uri: { path },
    getText: () => text,
    positionAt: (offset: number) => {
      const lines = text.slice(0, offset).split('\n');
      return { line: lines.length - 1, character: lines.at(-1)!.length };
    },
  };
}

it('warns on unknown sx utilities and leaves known and arbitrary utilities alone', () => {
  const source = "import { sx } from '@cssxio/cssx'; sx('p-4 text-copy-body w-[calc(100%-1rem)]');";
  const editor = createEditor();
  const diagnostics = provideDiagnostics(editor, createDocument(source));

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({
    message: expect.stringContaining('text-copy-body'),
    severity: editor.DiagnosticSeverity.Warning,
    source: 'CSSX',
  });
});

it('warns for unknown utilities in an Effect UI builder sx call but ignores raw builder classes', () => {
  const source = [
    "import * as cssx from '@cssxio/cssx';",
    "h.div.class(cssx.sx('text-copy-body'));",
    "h.div.class('external-class');",
  ].join('\n');
  const diagnostics = provideDiagnostics(createEditor(), createDocument(source));

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({ message: expect.stringContaining('text-copy-body'), source: 'CSSX' });
});

it('does not warn on create maps or ordinary class attributes', () => {
  const source = [
    "import { create } from '@cssxio/cssx';",
    "create({ root: 'external-class' });",
    '<div className={"external-class"} />',
  ].join('\n');

  expect(provideDiagnostics(createEditor(), createDocument(source))).toEqual([]);
});

it('uses project compiler semantics, custom variants, and typo suggestions', () => {
  const project = createProjectSnapshot(`
    @theme { --color-brand: #123456; }
    @utility brand-text { color: var(--color-brand); }
    @custom-variant data-open (&:where([data-state="open"]));
  `);
  const source = "import { sx } from '@cssxio/cssx'; sx('data-open:brand-text text-smm');";
  const diagnostics = provideDiagnostics(createEditor(), createDocument(source), project);

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({
    code: 'cssx-unknown-utility',
    message: expect.stringContaining('Did you mean "text-sm"?'),
    source: 'CSSX',
  });
});

it('uses the shared compiler policy report for nested static candidates and exact source locations', () => {
  const project = createProjectSnapshot('', {
    rootPath: '/workspace/app',
    policy: { rules: { arbitraryColors: 'error', arbitrarySpacing: 'warn' } },
  });
  const source = [
    "import { sx } from '@cssxio/cssx';",
    "export const className = sx(enabled ? 'bg-[#ff0000]' : 'p-[17px]');",
  ].join('\n');
  const diagnostics = provideDiagnostics(createEditor(), createDocument(source), project);

  expect(diagnostics).toHaveLength(2);
  expect(diagnostics[0]).toMatchObject({
    code: 'cssx/arbitrary-colors',
    message: expect.stringContaining('theme token'),
    severity: 1,
    source: 'CSSX',
    range: {
      start: { line: 1, character: expect.any(Number) },
      end: { line: 1, character: expect.any(Number) },
    },
  });
  expect(diagnostics[1]).toMatchObject({
    code: 'cssx/arbitrary-spacing',
    severity: 2,
    source: 'CSSX',
  });
});

it('does not match a file-scoped policy exception when the document is outside the project root', () => {
  const project = createProjectSnapshot('', {
    rootPath: '/workspace/app/',
    policy: {
      rules: { arbitraryColors: 'warn' },
      exceptions: [
        {
          ruleId: 'cssx/arbitrary-colors',
          candidate: 'bg-[#ff0000]',
          source: 'src/Card.tsx',
          reason: 'Only this project file is exempt.',
        },
      ],
    },
  });
  const diagnostics = provideDiagnostics(
    createEditor(),
    createDocument("import { sx } from '@cssxio/cssx'; sx('bg-[#ff0000]');", '/other/src/Card.tsx'),
    project,
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({ code: 'cssx/arbitrary-colors', source: 'CSSX' });
});

it('reports invalid policy settings as a separate source diagnostic', () => {
  const project = createProjectSnapshot('', { policy: { rules: { arbitraryColors: 'fatal' } } });
  const diagnostics = provideDiagnostics(
    createEditor(),
    createDocument("import { sx } from '@cssxio/cssx'; sx('p-4');"),
    project,
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({
    code: 'cssx-policy-config',
    severity: 1,
    message: expect.stringContaining('policy.rules.arbitraryColors'),
  });
});

it('does not offer an unsafe replacement for selectors that need host-string escaping', () => {
  const project = createProjectSnapshot('');
  const diagnostics = provideDiagnostics(
    createEditor(),
    createDocument("import { sx } from '@cssxio/cssx'; sx('[&:hover]:text-smm');"),
    project,
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({ source: 'CSSX' });
  expect(diagnostics[0]?.code).toBeUndefined();
  expect(diagnostics[0]?.message).not.toContain('Did you mean');
});

it('uses a safe document-start range when no token range is available', () => {
  const editor = createEditor();
  const document = createDocument('source text');
  const tokenRange = { start: { line: 1, character: 2 }, end: { line: 1, character: 5 } };

  expect(diagnosticRange(editor, document, { range: tokenRange })).toBe(tokenRange);
  expect(diagnosticRange(editor, document, undefined)).toEqual({
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  });
});

it('reports malformed project themes once and suppresses guesses based on a default theme', () => {
  const project = createProjectSnapshot('@utility invalid { color red; }');
  const diagnostics = provideDiagnostics(createEditor(), createDocument("sx('unknown')"), project);

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]).toMatchObject({
    code: 'cssx-theme-error',
    message: expect.stringContaining('CSSX @utility'),
    severity: 1,
  });
});
