import { expect, it } from 'vitest';

// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { createProjectSnapshot } from './project-resolver.js';
// @ts-expect-error The editor extension ships CommonJS without declaration files.
import { provideCompletionItems } from './provide-completion-items.js';

function createEditor(options: { suggestions?: boolean; classFunctions?: string[] } = {}) {
  class Range {
    constructor(
      readonly start: unknown,
      readonly end: unknown,
    ) {}
  }
  class CompletionItem {
    insertText?: string;
    range?: unknown;
    detail?: string;
    documentation?: unknown;

    constructor(
      readonly label: string,
      readonly kind: string,
    ) {}
  }
  class MarkdownString {
    constructor(readonly value: string) {}
  }
  return {
    CompletionItem,
    CompletionItemKind: { Color: 'color', Keyword: 'keyword', Value: 'value' },
    MarkdownString,
    Range,
    workspace: {
      getConfiguration: () => ({
        get(name: string, fallback: unknown) {
          if (name === 'suggestions') {
            return options.suggestions ?? fallback;
          }
          if (name === 'classFunctions') {
            return options.classFunctions ?? [];
          }
          return fallback;
        },
      }),
    },
  };
}

function createDocument(text: string) {
  const lines = text.split('\n');
  const starts: number[] = [];
  lines.forEach((line, index) => starts.push(index === 0 ? 0 : starts[index - 1]! + lines[index - 1]!.length + 1));
  return {
    getText: () => text,
    offsetAt: ({ line, character }: { line: number; character: number }) => starts[line]! + character,
    positionAt(offset: number) {
      let line = 0;
      for (let index = 1; index < starts.length; index += 1) {
        if (starts[index]! > offset) {
          break;
        }
        line = index;
      }
      return { line, character: offset - starts[line]! };
    },
  };
}

it('completes multiline cssx.create strings and includes concrete text and color values', () => {
  const text = "import * as cssx from '@cssxio/cssx';\nconst styles = cssx.create({\n  root: 'text-',\n});";
  const editor = createEditor();
  const document = createDocument(text);
  const position = document.positionAt(text.indexOf('text-') + 'text-'.length);
  const items = provideCompletionItems(editor, document, position);

  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: 'text-sm', kind: 'value' }),
      expect.objectContaining({ label: 'text-red-500', kind: 'color' }),
    ]),
  );
});

it('completes utilities inside an Effect UI HTML builder sx call', () => {
  const text = [
    "import * as cssx from '@cssxio/cssx';",
    "import { Html } from '@effect/ui/html';",
    "const View = (h: Html.H<never>) => h.div.class(cssx.sx('hover:bg-'));",
  ].join('\n');
  const document = createDocument(text);
  const prefixEnd = text.indexOf('hover:bg-') + 'hover:bg-'.length;
  const items = provideCompletionItems(createEditor(), document, document.positionAt(prefixEnd));

  expect(items).toEqual(
    expect.arrayContaining([expect.objectContaining({ label: 'hover:bg-blue-500', kind: 'color' })]),
  );
});

it('completes custom project utilities, color tokens, and custom variants through the compiler catalog', () => {
  const project = createProjectSnapshot(`
    @theme { --color-brand: #123456; }
    @utility brand-text { color: var(--color-brand); }
    @custom-variant data-open (&:where([data-state="open"]));
  `);
  const customUtility = "import { sx } from '@cssxio/cssx'; sx('data-open:brand-');";
  const customDocument = createDocument(customUtility);
  const customItems = provideCompletionItems(
    createEditor(),
    customDocument,
    customDocument.positionAt(customUtility.indexOf('brand-') + 'brand-'.length),
    project,
  );
  expect(customItems).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ label: 'data-open:brand-text', detail: 'Project-defined CSSX utility' }),
    ]),
  );

  const color = "sx('bg-br')";
  const colorDocument = createDocument(color);
  expect(
    provideCompletionItems(createEditor(), colorDocument, colorDocument.positionAt(color.length - 2), project),
  ).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'bg-brand', detail: 'Project theme color' })]));
});

it('completes utilities in a cssx.create map used by an Effect UI view', () => {
  const text = [
    "import * as cssx from '@cssxio/cssx';",
    "import { Html } from '@effect/ui/html';",
    "const styles = cssx.create({ root: 'text-' });",
    'const View = (h: Html.H<never>) => h.div.class(cssx.props(styles.root).className);',
  ].join('\n');
  const document = createDocument(text);
  const prefixEnd = text.indexOf('text-') + 'text-'.length;
  const items = provideCompletionItems(createEditor(), document, document.positionAt(prefixEnd));

  expect(items).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'text-sm', kind: 'value' })]));
});

it('filters a utility prefix while retaining its variant and replacement range', () => {
  const text = "const value = ui.sxPlus('hover:an";
  const editor = createEditor({ classFunctions: ['ui.sxPlus'] });
  const document = createDocument(text);
  const position = document.positionAt(text.length);
  const items = provideCompletionItems(editor, document, position);

  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: 'hover:animate-spin',
        insertText: 'hover:animate-spin',
        range: expect.objectContaining({
          start: { line: 0, character: text.indexOf('hover:') },
          end: { line: 0, character: text.length },
        }),
      }),
    ]),
  );
});

it('offers variant keywords when a utility string starts empty', () => {
  const text = "sx('";
  const editor = createEditor();
  const document = createDocument(text);
  const items = provideCompletionItems(editor, document, document.positionAt(text.length));

  expect(items).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'sm:', kind: 'keyword' })]));
  expect(items?.[0]?.range).toBeInstanceOf(editor.Range);
});

it('preserves bracketed arbitrary-variant colons when filtering utilities', () => {
  const text = "sx('[&:hover]:text-";
  const document = createDocument(text);
  const items = provideCompletionItems(createEditor(), document, document.positionAt(text.length));

  expect(items).toEqual(
    expect.arrayContaining([expect.objectContaining({ label: '[&:hover]:text-sm', insertText: '[&:hover]:text-sm' })]),
  );
});

it('does not offer unrelated utilities inside unfinished arbitrary values or fallbacks', () => {
  const editor = createEditor();
  for (const source of ["sx('w-[calc(100vw - 2rem", "sx('animation-duration-(--duration, 1s"] as const) {
    const document = createDocument(source);
    const items = provideCompletionItems(editor, document, document.positionAt(source.length));
    expect(items).toEqual([]);
  }
});

it('matches decoded selectors and inserts their exact escaped source prefix', () => {
  const source = String.raw`sx("[&[data-label=\"[\"] h1]:text-`;
  const document = createDocument(source);
  const items = provideCompletionItems(createEditor(), document, document.positionAt(source.length));

  expect(items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: '[&[data-label="["] h1]:text-sm',
        insertText: String.raw`[&[data-label=\"[\"] h1]:text-sm`,
        range: expect.objectContaining({
          start: { line: 0, character: source.indexOf('[&') },
          end: { line: 0, character: source.length },
        }),
      }),
    ]),
  );
  const item = items?.find((candidate: { label: string }) => candidate.label === '[&[data-label="["] h1]:text-sm');
  const range = item?.range as { start: { character: number }; end: { character: number } };
  expect(source.slice(0, range.start.character) + item?.insertText + source.slice(range.end.character)).toBe(
    String.raw`sx("[&[data-label=\"[\"] h1]:text-sm`,
  );
});

it('skips suggestions when disabled or outside CSSX utility strings', () => {
  const text = "sx('text-";
  const position = createDocument(text).positionAt(text.length);

  expect(provideCompletionItems(createEditor({ suggestions: false }), createDocument(text), position)).toBeUndefined();
  expect(provideCompletionItems(createEditor(), createDocument('const value = 1'), position)).toBeUndefined();

  const effectUiClass = "h.div.class('text-')";
  const effectUiClassDocument = createDocument(effectUiClass);
  const effectUiClassPosition = effectUiClassDocument.positionAt(effectUiClass.indexOf('text-') + 'text-'.length);
  expect(provideCompletionItems(createEditor(), effectUiClassDocument, effectUiClassPosition)).toBeUndefined();
});
