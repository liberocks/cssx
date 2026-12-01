import { describe, expect, it } from 'vitest';

import { analyzeCssxSource, formatSourceInternals } from '../../src/format-source';

describe('analyzeCssxSource', () => {
  it('finds candidates from aliased and namespace sx imports with source ranges', () => {
    const source = [
      "import { sx as style } from '@cssxio/cssx';",
      "import * as cssx from '@cssxio/cssx';",
      "style('p-4 hover:bg-blue-500');",
      "style('');",
      'cssx.sx(`text-white`);',
      'const ordinary = (sx: (value: string) => string) => sx("not-cssx");',
    ].join('\n');

    const result = analyzeCssxSource(source, { filename: 'src/Button.tsx' });
    expect(result.diagnostics).toEqual([]);
    expect(result.candidates.map(({ candidate }) => candidate)).toEqual(['p-4', 'hover:bg-blue-500', 'text-white']);
    for (const found of result.candidates) {
      expect(source.slice(found.start, found.end)).toBe(found.candidate);
    }
  });

  it('only reads literal branches and leaves escaped candidates with a safe containing range', () => {
    const source = [
      "import { sx } from '@cssxio/cssx';",
      'sx(["p-2", ready ? "bg-white" : `text-black`]);',
      'sx(`p-\\x34`);',
      'sx(`dynamic-${value}`);',
    ].join('\n');

    const result = analyzeCssxSource(source, { filename: 'src/Card.tsx' });
    expect(result.candidates.map(({ candidate }) => candidate)).toEqual(['p-2', 'bg-white', 'text-black', 'p-4']);
    const escaped = result.candidates.at(-1)!;
    expect(source.slice(escaped.start, escaped.end)).toBe('p-\\x34');
  });

  it('reports malformed source and invalid static utility-list syntax without editing input', () => {
    const malformed = analyzeCssxSource("import { sx } from '@cssxio/cssx'; sx('p-4';", {
      filename: 'src/Broken.tsx',
    });
    expect(malformed.candidates).toEqual([]);
    expect(malformed.diagnostics[0]).toMatchObject({ message: expect.any(String), start: expect.any(Number) });

    const invalidList = analyzeCssxSource("import { sx } from '@cssxio/cssx'; sx('p-[broken');", {
      filename: 'src/Broken.tsx',
    });
    expect(invalidList.candidates).toEqual([]);
    expect(invalidList.diagnostics[0]?.message).toContain('Invalid utility list');
  });

  it('maps multiple escaped candidates to the containing literal and uses deterministic tie ordering', () => {
    const source = "import { sx } from '@cssxio/cssx'; sx(`p-\\x34 bg-\\x77hite`);";
    const result = analyzeCssxSource(source, { filename: 'src/Escaped.tsx' });
    expect(result.candidates.map(({ candidate }) => candidate)).toEqual(['bg-white', 'p-4']);
    expect(result.candidates[0]?.start).toBe(result.candidates[1]?.start);
    expect(result.candidates[0]?.end).toBe(result.candidates[1]?.end);
    expect(formatSourceInternals.compareText('a', 'b')).toBeLessThan(0);
    expect(formatSourceInternals.compareText('b', 'a')).toBeGreaterThan(0);
    expect(formatSourceInternals.compareText('a', 'a')).toBe(0);
    expect(formatSourceInternals.compareSourceDiagnostics({ message: 'a' }, { message: 'b' })).toBeLessThan(0);
    expect(formatSourceInternals.compareSourceDiagnostics({ message: 'b' }, { message: 'a' })).toBeGreaterThan(0);
    expect(formatSourceInternals.compareSourceDiagnostics({ message: 'a' }, { message: 'b', start: 1 })).toBeLessThan(
      0,
    );
    expect(
      formatSourceInternals.compareSourceDiagnostics({ message: 'a', start: 1 }, { message: 'b' }),
    ).toBeGreaterThan(0);
    expect(formatSourceInternals.compareSourceDiagnostics({ message: 'a', start: 1 }, { message: 'a', start: 1 })).toBe(
      0,
    );
  });

  it('covers parser exceptions, parser errors without labels, and static node filtering', () => {
    const parserFailure = formatSourceInternals.analyzeCssxSourceWithParser(
      '',
      { filename: 'src/Failure.tsx' },
      (() => {
        throw 'parser failed';
      }) as never,
    );
    expect(parserFailure.diagnostics).toEqual([{ message: 'parser failed' }]);

    const parserErrors = formatSourceInternals.analyzeCssxSourceWithParser(
      '',
      { filename: 'src/Failure.tsx' },
      (() => ({ errors: [{ message: 'syntax failed', labels: [] }] })) as never,
    );
    expect(parserErrors.diagnostics).toEqual([{ message: 'syntax failed', start: undefined, end: undefined }]);

    const literal = { type: 'Literal', value: 'p-4' };
    expect(formatSourceInternals.staticStringNodes(undefined)).toEqual([]);
    expect(formatSourceInternals.staticStringNodes(1 as never)).toEqual([]);
    expect(formatSourceInternals.staticStringNodes({ type: 'Literal', value: 4 })).toEqual([]);
    expect(formatSourceInternals.staticStringNodes({ type: 'TemplateLiteral', expressions: [1], quasis: [] })).toEqual(
      [],
    );
    expect(
      formatSourceInternals.staticStringNodes({
        type: 'TemplateLiteral',
        quasis: [{ value: { cooked: 'p-4' } }],
      }),
    ).toEqual([{ type: 'TemplateLiteral', quasis: [{ value: { cooked: 'p-4' } }] }]);
    expect(
      formatSourceInternals.staticStringNodes({
        type: 'ArrayExpression',
        elements: [null, literal],
      }),
    ).toEqual([literal]);
    expect(formatSourceInternals.staticStringNodes({ type: 'ArrayExpression' })).toEqual([]);
    expect(
      formatSourceInternals.staticStringNodes({
        type: 'ConditionalExpression',
        consequent: literal,
        alternate: literal,
      }),
    ).toEqual([literal, literal]);
    expect(
      formatSourceInternals.staticStringNodes({ type: 'LogicalExpression', left: literal, right: literal }),
    ).toEqual([literal, literal]);
    for (const type of ['ParenthesizedExpression', 'TSAsExpression', 'TSSatisfiesExpression']) {
      expect(formatSourceInternals.staticStringNodes({ type, expression: literal })).toEqual([literal]);
    }
    expect(formatSourceInternals.staticStringNodes({ type: 'OtherExpression' })).toEqual([]);
    expect(formatSourceInternals.stringValue({ type: 'Literal', value: 'p-4' })).toBe('p-4');
    expect(
      formatSourceInternals.stringValue({
        type: 'TemplateLiteral',
        expressions: [],
        quasis: [{ value: { cooked: 'p-4' } }],
      }),
    ).toBe('p-4');
    expect(formatSourceInternals.stringValue({ type: 'TemplateLiteral', expressions: [1] })).toBeUndefined();
    expect(formatSourceInternals.stringValue({ type: 'TemplateLiteral', expressions: [], quasis: [] })).toBeUndefined();
    expect(formatSourceInternals.stringValue({ type: 'OtherExpression' })).toBeUndefined();
    expect(formatSourceInternals.errorMessage(new Error('regular failure'))).toBe('regular failure');
    expect(formatSourceInternals.errorMessage('raw failure')).toBe('raw failure');
  });

  it('tolerates parser call nodes with an omitted argument array', () => {
    const identifier = (name: string) => ({ type: 'Identifier', name });
    const program = {
      type: 'Program',
      body: [
        {
          type: 'ImportDeclaration',
          source: { type: 'Literal', value: '@cssxio/cssx' },
          specifiers: [{ type: 'ImportSpecifier', imported: identifier('sx'), local: identifier('sx') }],
        },
        {
          type: 'ExpressionStatement',
          expression: { type: 'CallExpression', callee: identifier('sx') },
        },
      ],
    };
    const result = formatSourceInternals.analyzeCssxSourceWithParser(
      '',
      { filename: 'src/IncompleteAst.tsx' },
      (() => ({ errors: [], program })) as never,
    );

    expect(result).toEqual({ candidates: [], diagnostics: [] });
  });
});
