import { expect, it } from 'vitest';

import { compileCornerShapeUtility } from '../utilities/paint/compile-corner-shape-utility';
import { compileSourceUtilities } from './compile-source-utilities';
import { compileUtilities } from './compile-utilities';

it('compiles candidates into classes, entries, and CSS', async () => {
  const result = await compileUtilities(['p-1', 'hidden'], (candidate) => `c${candidate}`);
  expect(result.classes['p-1']).toBe('cp-1');
  expect(result.classes.hidden).toBe('chidden');
  expect(result.css).toContain('.cp-1{padding:calc(0.25rem * 1);}');
  expect(result.css).toContain('.chidden{display:none;}');
  expect(result.entries).toHaveLength(2);
});

it('honors composite alias and included-class filters through the list compiler', async () => {
  const result = await compileUtilities(
    ['p-1', 'hidden'],
    (candidate) => `c${candidate}`,
    '',
    { 'cp-1': ['alias'] },
    new Set(['alias']),
  );
  expect(result.css).toContain('.alias{padding:calc(0.25rem * 1);}');
  expect(result.css).not.toContain('display: none');
});

it('compiles intrinsic sizing values with responsive variants', async () => {
  const result = await compileUtilities(['md:h-fit'], () => 'x');

  expect(result.css).toBe('@media (width >= 48rem){.x{height:fit-content;}}');
});

it('compiles corner shape shorthand and per-corner utilities', async () => {
  const classNames: Readonly<Record<string, string>> = {
    'corner-[round scoop]': 'cornerShorthand',
    'corner-tl-scoop': 'cornerTopLeft',
    'corner-br-[superellipse(-2.5)]': 'cornerBottomRight',
  };
  const result = await compileUtilities(
    ['corner-[round scoop]', 'corner-tl-scoop', 'corner-br-[superellipse(-2.5)]'],
    (candidate) => classNames[candidate]!,
  );

  expect(result.css).toContain('.cornerShorthand{corner-shape:round scoop;}');
  expect(result.css).toContain('.cornerTopLeft{corner-top-left-shape:scoop;}');
  expect(result.css).toContain('.cornerBottomRight{corner-bottom-right-shape:superellipse(-2.5);}');
});

it('rejects URL corner values without affecting later valid corner rules', async () => {
  expect(compileCornerShapeUtility('corner-[url(x"y)/*")]', false)).toBeNull();
  await expect(compileUtilities(['corner-[url(x"y)/*")]'], () => 'unsafeCorner')).rejects.toThrow(
    'cannot compile utility',
  );

  const result = await compileUtilities(['corner-[var(--shape)]', 'corner-round'], (candidate) =>
    candidate === 'corner-round' ? 'validCorner' : 'variableCorner',
  );

  expect(result.css).toContain('.variableCorner{corner-shape:var(--shape);}');
  expect(result.css).toContain('.validCorner{corner-shape:round;}');
});

it('orders a responsive corner-shape shorthand after a base physical corner utility', async () => {
  const classNames: Readonly<Record<string, string>> = {
    'corner-tl-scoop': 'cornerTopLeft',
    'sm:corner-round': 'responsiveCorner',
  };
  const result = await compileUtilities(['corner-tl-scoop', 'sm:corner-round'], (candidate) => classNames[candidate]!);

  const baseIndex = result.css.indexOf('corner-top-left-shape:scoop');
  const responsiveIndex = result.css.indexOf('corner-shape:round');
  expect(baseIndex).toBeGreaterThanOrEqual(0);
  expect(responsiveIndex).toBeGreaterThanOrEqual(0);
  expect(baseIndex).toBeLessThan(responsiveIndex);
});

it('rejects unsupported utilities', async () => {
  await expect(compileUtilities(['not-understood'], (candidate) => candidate)).rejects.toThrow(
    'cannot compile utility',
  );
});

it('compiles source utilities using the utility strings as selectors', async () => {
  const result = await compileSourceUtilities(['p-1', 'hidden']);
  expect(result.classes['p-1']).toBe('p-1');
  expect(result.css).toContain('.p-1{padding:calc(0.25rem * 1);}');
  expect(result.css).toContain('.hidden{display:none;}');
});
