import { describe, expect, it } from 'vitest';

import { compileCornerShapeUtility } from './compile-corner-shape-utility';

describe('compileCornerShapeUtility', () => {
  it.each(['round', 'scoop', 'bevel', 'notch', 'square', 'squircle'])('compiles the %s shape shorthand', (value) => {
    expect(compileCornerShapeUtility(`corner-${value}`, false)).toEqual({ property: 'corner-shape', value });
  });

  it.each(['inherit', 'initial', 'revert', 'revert-layer', 'unset'])(
    'compiles the %s CSS-wide shorthand value',
    (value) => {
      expect(compileCornerShapeUtility(`corner-${value}`, false)).toEqual({ property: 'corner-shape', value });
    },
  );

  it.each([
    ['tl', 'corner-top-left-shape'],
    ['tr', 'corner-top-right-shape'],
    ['bl', 'corner-bottom-left-shape'],
    ['br', 'corner-bottom-right-shape'],
  ])('maps the %s position to its physical longhand', (position, property) => {
    expect(compileCornerShapeUtility(`corner-${position}-scoop`, false)).toEqual({ property, value: 'scoop' });
  });

  it('resolves bracketed shape values, lists, and variable shorthand', () => {
    expect(compileCornerShapeUtility('corner-[superellipse(2.5)]', false)).toEqual({
      property: 'corner-shape',
      value: 'superellipse(2.5)',
    });
    expect(compileCornerShapeUtility('corner-[round scoop]', false)).toEqual({
      property: 'corner-shape',
      value: 'round scoop',
    });
    expect(compileCornerShapeUtility('corner-tl-[superellipse(-infinity)]', false)).toEqual({
      property: 'corner-top-left-shape',
      value: 'superellipse(-infinity)',
    });
    expect(compileCornerShapeUtility('corner-(--corner-shape)', false)).toEqual({
      property: 'corner-shape',
      value: 'var(--corner-shape)',
    });
  });

  it('rejects negative, empty, unsafe, malformed, and unknown utilities', () => {
    expect(compileCornerShapeUtility('corner-round', true)).toBeNull();
    expect(compileCornerShapeUtility('corner-[]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-()', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round;display:none]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[{round}]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round/* unfinished]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round/* valid */]', false)).toEqual({
      property: 'corner-shape',
      value: 'round/* valid */',
    });
    expect(compileCornerShapeUtility('corner-[round(/*)*/]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round\\"/*]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round[/*]*/]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[var(--shape,[round)]]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[var(--shape,[round])]', false)).toEqual({
      property: 'corner-shape',
      value: 'var(--shape,[round])',
    });
    expect(compileCornerShapeUtility('corner-["round\n"]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[url(x"y)/*")]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[URL(x)]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[u\\72l(x)]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[u\\72 l(x)]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[\\url(x)]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[var(--shape,url(x"y)/*"))]', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-[round/* url(x) */]', false)).toEqual({
      property: 'corner-shape',
      value: 'round/* url(x) */',
    });
    expect(compileCornerShapeUtility('corner-[var(--url)]', false)).toEqual({
      property: 'corner-shape',
      value: 'var(--url)',
    });
    expect(compileCornerShapeUtility('corner-[var(--shape,"url(x)")]', false)).toEqual({
      property: 'corner-shape',
      value: 'var(--shape,"url(x)")',
    });
    expect(compileCornerShapeUtility('corner-[round', false)).toBeNull();
    expect(compileCornerShapeUtility('corner-unknown', false)).toBeNull();
    expect(compileCornerShapeUtility('rounded-lg', false)).toBeNull();
  });
});
