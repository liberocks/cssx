import { parseSync } from 'oxc-parser';
import { describe, expect, it } from 'vitest';

import { migrateInternals } from '../../src/migrate';

type TestNode = Record<string, unknown> & { type: string; start?: number; end?: number };

function parse(source: string): TestNode {
  return parseSync('internal-fixture.tsx', source).program as unknown as TestNode;
}

function nodes(source: string, type: string): TestNode[] {
  const found: TestNode[] = [];
  migrateInternals.walk(parse(source), [], (node) => {
    if (node.type === type) {
      found.push(node);
    }
  });
  return found;
}

function classExpression(source: string): TestNode {
  return classExpressionIn(parse(source));
}

function classExpressionIn(program: TestNode): TestNode {
  const attribute = nodesFromProgram(program, 'JSXAttribute').find((node) => {
    const name = node.name as TestNode | undefined;
    return name?.name === 'className';
  });
  const value = attribute?.value as TestNode | undefined;
  if (!value) {
    throw new Error('Fixture has no className value.');
  }
  return value.type === 'JSXExpressionContainer' ? (value.expression as TestNode) : value;
}

function nodesFromProgram(program: TestNode, type: string): TestNode[] {
  const found: TestNode[] = [];
  migrateInternals.walk(program, [], (node) => {
    if (node.type === type) {
      found.push(node);
    }
  });
  return found;
}

describe('migrate internals', () => {
  it('covers parser diagnostics, malformed parser nodes, and missing source ranges', () => {
    const defaultFilename = migrateInternals.migrateSourceWithParser('', {}, parseSync);
    expect(defaultFilename.changed).toBe(false);

    const parserErrors = migrateInternals.migrateSourceWithParser('source', {}, (() => ({
      errors: [
        { labels: [], message: 'no location' },
        { labels: [{ start: 2 }], message: 'start only' },
        { labels: [{}], message: 'no range' },
      ],
      program: { type: 'Program', body: [] },
    })) as never);
    expect(parserErrors.diagnostics.map(({ start, end }) => [start, end])).toEqual([
      [0, 0],
      [2, 2],
      [0, 0],
    ]);

    const thrownString = migrateInternals.migrateSourceWithParser('source', { filename: 'input.tsx' }, (() => {
      throw 'parser string failure';
    }) as never);
    expect(thrownString.diagnostics[0]?.message).toBe('parser string failure');

    const emptyExpressionProgram = {
      type: 'Program',
      body: [
        {
          type: 'JSXAttribute',
          name: { type: 'JSXIdentifier', name: 'className' },
          value: { type: 'JSXExpressionContainer', expression: null },
        },
      ],
    };
    const noExpression = migrateInternals.migrateSourceWithParser('', { filename: 'input.tsx' }, (() => ({
      errors: [],
      program: emptyExpressionProgram,
    })) as never);
    expect(noExpression).toMatchObject({ changed: false, transformed: 0, diagnostics: [] });

    const noRangeLiteralProgram = {
      type: 'Program',
      body: [
        {
          type: 'JSXAttribute',
          name: { type: 'JSXIdentifier', name: 'className' },
          value: {
            type: 'JSXExpressionContainer',
            expression: { type: 'Literal', value: 'p-2' },
          },
        },
      ],
    };
    expect(
      migrateInternals.migrateSourceWithParser('', { filename: 'input.tsx' }, (() => ({
        errors: [],
        program: noRangeLiteralProgram,
      })) as never),
    ).toMatchObject({ changed: true, transformed: 1 });

    for (const expression of [
      { type: 'Identifier', name: 'runtime' },
      { type: 'Identifier', name: 'runtime', start: 3 },
      { type: 'Identifier', name: 'runtime', end: 7 },
    ]) {
      const program = {
        type: 'Program',
        body: [
          {
            type: 'JSXAttribute',
            name: { type: 'JSXIdentifier', name: 'className' },
            value: { type: 'JSXExpressionContainer', expression },
          },
        ],
      };
      const result = migrateInternals.migrateSourceWithParser('0123456789', { filename: 'input.tsx' }, (() => ({
        errors: [],
        program,
      })) as never);
      expect(result.diagnostics[0]?.code).toBe('CSSX_MIGRATE_DYNAMIC');
    }
  });

  it('reports unexpected parser throws and returns parser diagnostics unchanged', () => {
    const thrown = migrateInternals.migrateSourceWithParser('source', { filename: 'input.tsx' }, (() => {
      throw new Error('parser unavailable');
    }) as never);
    expect(thrown.code).toBe('source');
    expect(thrown.diagnostics[0]?.message).toBe('parser unavailable');
    const parsed = migrateInternals.migrateSourceWithParser('<div', { filename: 'input.tsx' }, parseSync);
    expect(parsed.changed).toBe(false);
    expect(parsed.diagnostics[0]?.code).toBe('CSSX_MIGRATE_PARSE');
  });

  it('rewrites supported literal, array, conditional, logical, parenthesized, and helper expressions', () => {
    const helpers = new Map([
      ['cx', 'clsx'],
      ['classNames', 'classnames'],
    ]);
    const fixtures = [
      ['<div className="p-2" />', '"p-2"'],
      ['<div className={false} />', 'false'],
      ['<div className={null} />', 'null'],
      ['<div className={false && "p-2"} />', 'false && "p-2"'],
      ['<div className={active ? "p-2" : null} />', 'active ? "p-2" : null'],
      ['<div className={("p-2")} />', '("p-2")'],
      ['<div className={["p-2", active && "bg-primary"]} />', '["p-2", active && "bg-primary"]'],
    ] as const;
    for (const [markup, expected] of fixtures) {
      expect(migrateInternals.rewriteClassExpression(classExpression(markup), markup, helpers)).toBe(expected);
    }

    const clsx = `import { clsx as cx } from 'clsx'; const node = <div className={cx('p-2', active && 'bg-primary')} />;`;
    expect(
      migrateInternals.rewriteClassExpression(
        classExpression(clsx),
        clsx,
        migrateInternals.importedBindings(parse(clsx), new Map([['clsx', 'clsx']])),
      ),
    ).toBe("'p-2', active && 'bg-primary'");
    const objectMap = `import classNames from 'classnames'; const node = <div className={classNames({ active: enabled, 'p-2': true })} />;`;
    expect(
      migrateInternals.rewriteClassExpression(
        classExpression(objectMap),
        objectMap,
        migrateInternals.importedBindings(parse(objectMap), new Map([['classnames', 'classnames']])),
      ),
    ).toBe('Boolean(enabled) && "active", Boolean(true) && "p-2"');
  });

  it('rejects dynamic branches, unsupported helper shapes, and malformed helper arguments', () => {
    const helpers = new Map([['cx', 'clsx']]);
    const unknown = `<div className={value} />`;
    expect(migrateInternals.rewriteClassExpression(classExpression(unknown), unknown, helpers)).toBeNull();
    const spreadArray = `<div className={[...values]} />`;
    expect(migrateInternals.rewriteClassExpression(classExpression(spreadArray), spreadArray, helpers)).toBeNull();
    const dynamicArray = `<div className={["p-2", value]} />`;
    expect(migrateInternals.rewriteClassExpression(classExpression(dynamicArray), dynamicArray, helpers)).toBeNull();
    const dynamicCondition = `<div className={active ? value : "p-2"} />`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(dynamicCondition), dynamicCondition, helpers),
    ).toBeNull();
    const orExpression = `<div className={active || "p-2"} />`;
    expect(migrateInternals.rewriteClassExpression(classExpression(orExpression), orExpression, helpers)).toBeNull();
    const badParentheses = `<div className={(value)} />`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(badParentheses), badParentheses, helpers),
    ).toBeNull();
    const spreadCall = `import { clsx as cx } from 'clsx'; const node = <div className={cx(...values)} />;`;
    expect(migrateInternals.rewriteClassExpression(classExpression(spreadCall), spreadCall, helpers)).toBeNull();
    const unknownCall = `const node = <div className={cn('p-2')} />;`;
    expect(migrateInternals.rewriteClassExpression(classExpression(unknownCall), unknownCall, helpers)).toBeNull();
    const computedObject = `import { clsx as cx } from 'clsx'; const node = <div className={cx({ [name]: active })} />;`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(computedObject), computedObject, helpers),
    ).toBeNull();
    const dynamicObjectValue = `import { clsx as cx } from 'clsx'; const node = <div className={cx({ [name]: active })} />;`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(dynamicObjectValue), dynamicObjectValue, helpers),
    ).toBeNull();
    const memberCall = `const node = <div className={tools.clsx('p-2')} />;`;
    expect(migrateInternals.rewriteClassExpression(classExpression(memberCall), memberCall, helpers)).toBeNull();
    const dynamicLogical = `<div className={active && value} />`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(dynamicLogical), dynamicLogical, helpers),
    ).toBeNull();
    const dynamicHelperArgument = `import { clsx as cx } from 'clsx'; const node = <div className={cx(value)} />;`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(dynamicHelperArgument), dynamicHelperArgument, helpers),
    ).toBeNull();
    const nonStringObjectKey = `import { clsx as cx } from 'clsx'; const node = <div className={cx({ 1: active })} />;`;
    expect(
      migrateInternals.rewriteClassExpression(classExpression(nonStringObjectKey), nonStringObjectKey, helpers),
    ).toBeNull();
  });

  it('resolves helper imports conservatively and removes only a standalone, fully converted import', () => {
    const source = `import { clsx as cx } from 'clsx'; const node = <div className={cx('p-2')} />;`;
    const program = parse(source);
    const helpers = migrateInternals.importedBindings(program, new Map([['clsx', 'clsx']]));
    expect(helpers.get('cx')).toBe('clsx');
    const expression = classExpressionIn(program);
    const edits = migrateInternals.removeSafeHelperImports(
      program,
      source,
      helpers,
      new Map(),
      new Set([expression]),
      new Set(),
    );
    expect(migrateInternals.applyEdits(source, edits)).not.toContain("from 'clsx'");

    const shadowed = `import { clsx } from 'clsx'; function render(clsx) { return <div className={clsx('p-2')} />; }`;
    expect(migrateInternals.importedBindings(parse(shadowed), new Map([['clsx', 'clsx']])).has('clsx')).toBe(false);
    const unrelated = `import { clsx as cx } from 'clsx'; const value = cx('p-2');`;
    const unrelatedProgram = parse(unrelated);
    expect(
      migrateInternals.removeSafeHelperImports(
        unrelatedProgram,
        unrelated,
        migrateInternals.importedBindings(unrelatedProgram, new Map([['clsx', 'clsx']])),
        new Map(),
        new Set(),
        new Set(),
      ),
    ).toEqual([]);
    const multi = `import { clsx as cx, something } from 'clsx'; const node = <div className={cx('p-2')} />;`;
    const multiProgram = parse(multi);
    expect(
      migrateInternals.removeSafeHelperImports(
        multiProgram,
        multi,
        migrateInternals.importedBindings(multiProgram, new Map([['clsx', 'clsx']])),
        new Map(),
        new Set([classExpressionIn(multiProgram)]),
        new Set(),
      ),
    ).toEqual([]);

    expect(
      migrateInternals.importedBindings(parse(`import { clsx } from 'other';`), new Map([['clsx', 'clsx']])).size,
    ).toBe(0);
    expect(
      migrateInternals.importedBindings(
        {
          type: 'Program',
          body: [
            {
              type: 'ImportDeclaration',
              source: { type: 'Literal', value: 'clsx' },
              specifiers: [{ type: 'ImportSpecifier', imported: { type: 'Identifier', name: 'clsx' } }],
            },
          ],
        } as never,
        new Map([['clsx', 'clsx']]),
      ).size,
    ).toBe(0);
    const cva = `import { cva } from 'class-variance-authority'; const recipe = cva('p-2'); const node = <div className={recipe()} />;`;
    const cvaProgram = parse(cva);
    const recipes = migrateInternals.analyzeCvaRecipes(cvaProgram, cva, new Map([['cva', 'cva']]), 'cssxMigrate', []);
    expect(recipes[0]?.supported).toBe(true);
    const recipeCall = recipes[0]?.call;
    expect(recipeCall).toBeDefined();
    const recipeEdits = migrateInternals.removeSafeHelperImports(
      cvaProgram,
      cva,
      new Map(),
      new Map([['cva', 'cva']]),
      new Set(),
      new Set([recipeCall!]),
    );
    expect(recipeEdits).toHaveLength(1);

    const crlfSource = `import { cx } from 'clsx';\r\n<div className={cx('p-2')} />;`;
    const crlfEnd = crlfSource.indexOf('\r');
    const reference = { type: 'Identifier', name: 'cx' };
    const migratedCall = { type: 'CallExpression', callee: reference, arguments: [] };
    const crlfProgram = {
      type: 'Program',
      body: [
        {
          type: 'ImportDeclaration',
          end: crlfEnd,
          source: { type: 'Literal', value: 'clsx' },
          specifiers: [
            {
              type: 'ImportSpecifier',
              local: { type: 'Identifier', name: 'cx' },
              imported: { type: 'Identifier', name: 'cx' },
            },
          ],
        },
        {
          type: 'JSXAttribute',
          name: { type: 'JSXIdentifier', name: 'className' },
          value: { type: 'JSXExpressionContainer', expression: migratedCall },
        },
      ],
    };
    const crlfEdits = migrateInternals.removeSafeHelperImports(
      crlfProgram as never,
      crlfSource,
      new Map([['cx', 'clsx']]),
      new Map(),
      new Set([migratedCall]),
      new Set(),
    );
    expect(crlfEdits).toEqual([{ start: 0, end: crlfEnd + 2, text: '' }]);

    for (const [source, declaration] of [
      [`import { cx } from 'clsx';`, { type: 'ImportDeclaration', start: 0, specifiers: [] }],
      [`\nimport { cx } from 'clsx';`, { type: 'ImportDeclaration', specifiers: [] }],
      [`import { cx } from 'clsx';\n`, { type: 'ImportDeclaration', start: 0, end: 26, specifiers: [] }],
    ] as const) {
      const local = { type: 'Identifier', name: 'cx' };
      const use = { type: 'Identifier', name: 'cx' };
      const call = { type: 'CallExpression', callee: use, arguments: [] };
      const syntheticDeclaration = {
        ...declaration,
        specifiers: [{ type: 'ImportSpecifier', local, imported: local }],
      };
      const program = {
        type: 'Program',
        body: [
          syntheticDeclaration,
          {
            type: 'JSXAttribute',
            name: { type: 'JSXIdentifier', name: 'className' },
            value: { type: 'JSXExpressionContainer', expression: call },
          },
        ],
      };
      expect(
        migrateInternals.removeSafeHelperImports(
          program as never,
          source,
          new Map([['cx', 'clsx']]),
          new Map(),
          new Set([call]),
          new Set(),
        ),
      ).toHaveLength(1);
    }

    const retainedUse = `import { clsx as cx } from 'clsx'; const callback = cx;`;
    const retainedProgram = parse(retainedUse);
    expect(
      migrateInternals.removeSafeHelperImports(
        retainedProgram,
        retainedUse,
        migrateInternals.importedBindings(retainedProgram, new Map([['clsx', 'clsx']])),
        new Map(),
        new Set(),
        new Set(),
      ),
    ).toEqual([]);
  });

  it('analyzes static CVA recipes and rejects public, unused, dynamic, or unsupported recipes', () => {
    const binding = new Map([['cva', 'cva']]);
    const source = `import { cva } from 'class-variance-authority';
const button = cva('base', { variants: { size: { sm: 'p-2' } }, defaultVariants: { size: 'sm' }, compoundVariants: [{ size: 'sm', class: 'text-sm' }] });
function Button() { return <button className={button({ size: 'sm' })} />; }`;
    const program = parse(source);
    const diagnostics: unknown[] = [];
    const recipes = migrateInternals.analyzeCvaRecipes(program, source, binding, 'cssxMigrate', diagnostics as never);
    expect(recipes).toHaveLength(1);
    expect(recipes[0]?.supported).toBe(true);
    expect(migrateInternals.recipeUses(program, 'button').every((use) => use.supported)).toBe(true);
    expect(diagnostics).toEqual([]);

    const unsupportedSources = [
      `import { cva } from 'class-variance-authority'; const button = cva(base, { variants: {} });`,
      `import { cva } from 'class-variance-authority'; const button = cva('base', { ...config }); function X(){ return <div className={button()} />; }`,
      `import { cva } from 'class-variance-authority'; const button = cva('base', { [key]: {} }); function X(){ return <div className={button()} />; }`,
      `import { cva } from 'class-variance-authority'; const button = cva('base', { other: {} }); function X(){ return <div className={button()} />; }`,
      `import { cva } from 'class-variance-authority'; const button = cva('base', {}, {}); function X(){ return <div className={button()} />; }`,
      `import { cva } from 'class-variance-authority'; const button = cva('base'); const external = button();`,
      `import { cva } from 'class-variance-authority'; export const button = cva('base', { variants: {} }); function X(){ return <div className={button()} />; }`,
    ];
    for (const input of unsupportedSources) {
      const unsupportedProgram = parse(input);
      const output = migrateInternals.analyzeCvaRecipes(unsupportedProgram, input, binding, 'cssxMigrate', []);
      expect(output.every((recipe) => !recipe.supported)).toBe(true);
    }

    const noUse = `import { cva } from 'class-variance-authority'; const button = cva();`;
    expect(migrateInternals.analyzeCvaRecipes(parse(noUse), noUse, binding, 'cssxMigrate', [])[0]?.supported).toBe(
      false,
    );
    const notRecipe = `const button = makeRecipe();`;
    expect(migrateInternals.analyzeCvaRecipes(parse(notRecipe), notRecipe, binding, 'cssxMigrate', [])).toEqual([]);
    const computedProperty = parse(`const value = ({ [name]: 'x' });`);
    const property = nodes(`const value = ({ [name]: 'x' });`, 'Property')[0]!;
    expect(migrateInternals.isSupportedCvaProperty(property)).toBe(false);
    expect(migrateInternals.isSupportedCvaProperty({ type: 'SpreadElement' } as never)).toBe(false);
    const allowedProperty = nodes(`const value = ({ variants: {} });`, 'Property')[0]!;
    expect(migrateInternals.isSupportedCvaProperty(allowedProperty)).toBe(true);
    expect(computedProperty.type).toBe('Program');

    const noBase = `import { cva } from 'class-variance-authority'; const button = cva(); function X(){ return <div className={button()} />; }`;
    expect(migrateInternals.analyzeCvaRecipes(parse(noBase), noBase, binding, 'cssxMigrate', [])[0]?.supported).toBe(
      true,
    );
    const missingName = `import { cva } from 'class-variance-authority'; const button = cva();`;
    const missingNameProgram = parse(missingName);
    const declarator = nodesFromProgram(missingNameProgram, 'VariableDeclarator')[0]!;
    delete (declarator.id as TestNode).name;
    const missingNameDiagnostics: Array<{ message: string }> = [];
    migrateInternals.analyzeCvaRecipes(
      missingNameProgram,
      missingName,
      binding,
      'cssxMigrate',
      missingNameDiagnostics as never,
    );
    expect(missingNameDiagnostics[0]?.message).toContain('CVA recipe (unknown)');
    const missingRangeDiagnostics: Array<{ start: number; end: number }> = [];
    const unsupportedCall = nodesFromProgram(missingNameProgram, 'CallExpression').find((call) => {
      const callee = call.callee as TestNode | undefined;
      return callee?.name === 'cva';
    })!;
    delete unsupportedCall.start;
    delete unsupportedCall.end;
    migrateInternals.analyzeCvaRecipes(
      missingNameProgram,
      missingName,
      binding,
      'cssxMigrate',
      missingRangeDiagnostics as never,
    );
    expect(missingRangeDiagnostics[0]).toMatchObject({ start: 0, end: 0 });

    const missingRanges = `import { cva } from 'class-variance-authority'; const button = cva('base'); function X(){ return <div className={button()} />; }`;
    const missingRangesProgram = parse(missingRanges);
    const cvaCall = nodesFromProgram(missingRangesProgram, 'CallExpression').find((call) => {
      const callee = call.callee as TestNode | undefined;
      return callee?.name === 'cva';
    })!;
    delete cvaCall.start;
    delete cvaCall.end;
    const jsxCall = nodesFromProgram(missingRangesProgram, 'CallExpression').find((call) => {
      const callee = call.callee as TestNode | undefined;
      return callee?.name === 'button';
    })!;
    delete jsxCall.start;
    delete jsxCall.end;
    expect(() =>
      migrateInternals.migrateSourceWithParser(missingRanges, { filename: 'input.tsx' }, (() => ({
        errors: [],
        program: missingRangesProgram,
      })) as never),
    ).toThrow();
  });

  it('covers import insertion, CSSX recognition, edit validation, and position diagnostics', () => {
    const imports = parse(`import React from 'react'; const node = <div />;`);
    expect(
      migrateInternals.importInsertion(imports, `import React from 'react'; const node = <div />;`),
    ).toBeGreaterThan(0);
    expect(migrateInternals.insertCssxImport('const value = 1;', 'x.tsx', '@cssxio/cssx', 'cssxMigrate')).toContain(
      `import * as cssxMigrate from "@cssxio/cssx";`,
    );
    expect(
      migrateInternals.insertCssxImport("'use client';\nconst value = 1;", 'x.tsx', '@cssxio/cssx', 'cssxMigrate'),
    ).toContain("'use client';");
    expect(() => migrateInternals.insertCssxImport('<div', 'x.tsx', '@cssxio/cssx', 'cssxMigrate')).toThrow();
    expect(
      migrateInternals.importInsertion(parse(`'use client'; const value=1;`), `'use client'; const value=1;`),
    ).toBeGreaterThan(0);
    expect(migrateInternals.importInsertion(parse(`const value=1;`), `const value=1;`)).toBe(0);
    expect(migrateInternals.importInsertion({ type: 'Program', body: [] } as never, '#!/usr/bin/env node\n')).toBe(
      '#!/usr/bin/env node\n'.length,
    );
    expect(migrateInternals.importInsertion({ type: 'Program', body: [] } as never, '')).toBe(0);
    expect(
      migrateInternals.importInsertion({ type: 'Program', body: [{ type: 'ImportDeclaration' }] } as never, ''),
    ).toBe(0);
    expect(
      migrateInternals.importInsertion(
        {
          type: 'Program',
          body: [
            {
              type: 'ExpressionStatement',
              start: 3,
              expression: { type: 'Literal', value: 'use client' },
            },
          ],
        } as never,
        `'use client';`,
      ),
    ).toBe(3);
    expect(
      migrateInternals.importInsertion(
        {
          type: 'Program',
          body: [
            {
              type: 'ExpressionStatement',
              expression: { type: 'Literal', value: 'use client' },
            },
          ],
        } as never,
        `'use client';`,
      ),
    ).toBe(0);
    expect(migrateInternals.importInsertion({ type: 'Program', body: [] } as never, '#!/usr/bin/env node')).toBe(
      '#!/usr/bin/env node'.length,
    );
    expect(
      migrateInternals.importedNamespaceBindings(parse(`import { sx } from '@cssxio/cssx';`), '@cssxio/cssx'),
    ).toEqual(new Set());

    const already = `import * as cssx from '@cssxio/cssx'; const node=<div className={cssx.sx('p-2')} />;`;
    const expression = classExpression(already);
    expect(migrateInternals.isAlreadyMigrated(expression, new Set(['cssx']))).toBe(true);
    expect(migrateInternals.isAlreadyMigrated(classExpression(`<div className="p-2" />`), new Set(['cssx']))).toBe(
      false,
    );
    const recipeProps = `import * as cssx from '@cssxio/cssx'; const node=<div className={cssx.props([]).className} />;`;
    expect(migrateInternals.isAlreadyMigrated(classExpression(recipeProps), new Set(['cssx']))).toBe(true);
    const member = nodes(already, 'MemberExpression')[0]!;
    expect(migrateInternals.isCssxMember(member, 'sx', new Set(['cssx']))).toBe(true);
    expect(
      migrateInternals.isCssxMember(
        {
          type: 'StaticMemberExpression',
          computed: false,
          object: { type: 'Identifier', name: 'cssx' },
          property: { type: 'Identifier', name: 'sx' },
        } as never,
        'sx',
        new Set(['cssx']),
      ),
    ).toBe(true);
    expect(
      migrateInternals.isCssxMember(
        {
          type: 'MemberExpression',
          computed: true,
          object: { type: 'Identifier', name: 'cssx' },
          property: { type: 'Identifier', name: 'sx' },
        } as never,
        'sx',
        new Set(['cssx']),
      ),
    ).toBe(false);
    expect(migrateInternals.uniqueIdentifier(parse(`const cssxMigrate = 1;`), 'cssxMigrate')).toBe('cssxMigrate2');
    expect(migrateInternals.uniqueIdentifier(parse(`const value = 1;`), 'cssxMigrate')).toBe('cssxMigrate');
    expect(
      migrateInternals.isRecipeCall(
        { type: 'CallExpression', callee: { type: 'Identifier', name: 'button' } } as never,
        'button',
      ),
    ).toBe(true);
    expect(migrateInternals.isRecipeCall({ type: 'Identifier', name: 'button' } as never, 'button')).toBe(false);
    expect(
      migrateInternals.isRecipeCall(
        { type: 'CallExpression', callee: { type: 'Identifier', name: 'button' } } as never,
        null,
      ),
    ).toBe(false);
    expect(
      migrateInternals.applyEdits('abcd', [
        { start: 1, end: 2, text: 'X' },
        { start: 3, end: 4, text: 'Y' },
      ]),
    ).toBe('aXcY');
    expect(() =>
      migrateInternals.applyEdits('abcd', [
        { start: 0, end: 3, text: '' },
        { start: 2, end: 4, text: '' },
      ]),
    ).toThrow('Migration produced overlapping or invalid source edits');
    expect(() =>
      migrateInternals.applyEdits('abcd', [
        { start: 1, end: 2, text: 'X' },
        { start: 1, end: 3, text: 'Y' },
      ]),
    ).toThrow('Migration produced overlapping or invalid source edits');
    const marked = migrateInternals.diagnostic(
      'line one\nline two',
      10,
      20,
      'CSSX_MIGRATE_DYNAMIC',
      'message',
      'follow-up',
    );
    expect(marked).toMatchObject({ line: 2, column: 2, start: 10, end: 20, followUp: 'follow-up' });
  });

  it('collects binding patterns and exercises node, array, literal, and name guards', () => {
    const names = migrateInternals.locallyDeclaredNames(
      parse(
        `function render({ id, nested: { value }, ...rest }, [first, ...last]) { const { local } = rest; try { throw 1; } catch (error) {} } class View {}`,
      ),
    );
    for (const name of ['render', 'id', 'value', 'rest', 'first', 'last', 'local', 'error', 'View']) {
      expect(names.has(name)).toBe(true);
    }
    const collected = new Set<string>();
    migrateInternals.collectPatternNames(
      { type: 'TSParameterProperty', parameter: { type: 'Identifier', name: 'parameter' } },
      collected,
    );
    migrateInternals.collectPatternNames(
      { type: 'RestElement', argument: { type: 'Identifier', name: 'rest' } },
      collected,
    );
    migrateInternals.collectPatternNames(
      {
        type: 'ObjectPattern',
        properties: [{ type: 'RestElement', argument: { type: 'Identifier', name: 'spread' } }],
      },
      collected,
    );
    migrateInternals.collectPatternNames(
      { type: 'ArrayPattern', elements: [null, { type: 'Identifier', name: 'arrayItem' }] },
      collected,
    );
    migrateInternals.collectPatternNames(null, collected);
    migrateInternals.collectPatternNames({ type: 'UnrecognizedPattern' }, collected);
    migrateInternals.collectPatternNames({ type: 'ArrayPattern', elements: null }, collected);
    const directParameterNames = migrateInternals.locallyDeclaredNames({
      type: 'Program',
      body: [{ type: 'FunctionDeclaration', id: null, params: [{ type: 'Identifier', name: 'direct' }] }],
    } as never);
    expect(directParameterNames.has('direct')).toBe(true);
    const formalParameterNames = migrateInternals.locallyDeclaredNames({
      type: 'Program',
      body: [
        {
          type: 'FunctionDeclaration',
          id: null,
          params: [{ type: 'FormalParameter', pattern: { type: 'Identifier', name: 'formal' } }],
        },
      ],
    } as never);
    expect(formalParameterNames.has('formal')).toBe(true);
    expect([...collected].sort()).toEqual(['arrayItem', 'parameter', 'rest', 'spread']);

    expect(migrateInternals.arrayNodes(null)).toEqual([]);
    expect(migrateInternals.arrayNodes([{ type: 'Identifier', name: 'ok' }, null, 1])).toHaveLength(1);
    expect(migrateInternals.isNode(null)).toBe(false);
    expect(migrateInternals.isNode({ type: 1 })).toBe(false);
    expect(migrateInternals.isNode({ type: 'Identifier' })).toBe(true);
    const walked: string[] = [];
    migrateInternals.walk({ type: 'Root', children: [null, 1, { type: 'Child' }] } as never, [], (node) =>
      walked.push(node.type),
    );
    expect(walked).toEqual(['Root', 'Child']);
    expect(migrateInternals.identifier({ type: 'Identifier', name: 'id' })).toBe('id');
    expect(migrateInternals.identifier({ type: 'JSXIdentifier', name: 'div' })).toBe('div');
    expect(migrateInternals.identifier({ type: 'Literal', value: 'x' })).toBe('');
    expect(migrateInternals.callName({ type: 'Identifier', name: 'clsx' })).toBe('clsx');
    expect(migrateInternals.callName({ type: 'MemberExpression' })).toBe('');
    expect(migrateInternals.propertyName(null)).toBeNull();
    expect(migrateInternals.propertyName({ type: 'Identifier', name: 'key' })).toBe('key');
    expect(migrateInternals.propertyName({ type: 'Literal', value: 'aria-label' })).toBe('aria-label');
    expect(migrateInternals.propertyName({ type: 'NumericLiteral', value: 2 })).toBeNull();
    expect(migrateInternals.isStaticString({ type: 'Literal', value: 'x' })).toBe(true);
    expect(migrateInternals.isStaticString({ type: 'Literal', value: 2 })).toBe(false);
    expect(migrateInternals.isStaticString({ type: 'TemplateLiteral', expressions: [] })).toBe(true);
    expect(migrateInternals.isStaticString({ type: 'TemplateLiteral', expressions: [{ type: 'Identifier' }] })).toBe(
      false,
    );
    expect(migrateInternals.isStaticFalse({ type: 'Literal', value: false })).toBe(true);
    expect(migrateInternals.isStaticFalse({ type: 'Literal', value: true })).toBe(false);
    expect(migrateInternals.isStaticNull({ type: 'Literal', value: null })).toBe(true);
    expect(migrateInternals.isStaticNull({ type: 'Literal', value: false })).toBe(false);
  });
});
