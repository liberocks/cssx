import { expect, it } from 'vitest';

import { parseCssxCustomVariant } from './parse-cssx-custom-variant';

it('parses one static selector with safe comments, escapes, and source metadata', () => {
  const source = String.raw`@custom-variant /* name */ data-open /* selector */ (&/* ignored & */:where([data-state="open"])) ;`;
  const parsed = parseCssxCustomVariant(source, 0);

  expect(parsed.definition).toEqual({
    name: 'data-open',
    selector: '&/* ignored & */:where([data-state="open"])',
    source: { line: 1, column: 1 },
  });
  expect(source.slice(parsed.end - 1, parsed.end)).toBe(';');
  expect(Object.isFrozen(parsed.definition)).toBe(true);

  const escaped = parseCssxCustomVariant(String.raw`@custom-variant escaped (&\.active);`, 0);
  expect(escaped.definition.selector).toBe(String.raw`&\.active`);
});

it('rejects reserved names, missing slots, multiple slots, and selector lists', () => {
  for (const source of [
    '@custom-variant hover (&:hover);',
    '@custom-variant missing-slot (:hover);',
    '@custom-variant repeated-slot (&:hover &);',
    '@custom-variant list (&:hover, :focus);',
  ]) {
    expect(() => parseCssxCustomVariant(source, 0), source).toThrow();
  }
});

it('reports malformed delimiters and unsupported selector syntax at the definition', () => {
  for (const source of [
    '@custom-variant Upper (&:hover);',
    '@custom-variant missing-open &:hover;',
    '@custom-variant empty ();',
    '@custom-variant unmatched (&]);',
    '@custom-variant bracket (&[data-state=open);',
    '@custom-variant string (&[data-state="open]);',
    '@custom-variant comment (&/* unfinished);',
    '@custom-variant /* unfinished',
    '@custom-variant escaped-newline (&.foo\\\n.bar);',
    '@custom-variant unsafe (&<selector>);',
    `@custom-variant control (&[data-state="open\u0001"]);`,
    '@custom-variant injection (&:hover { color: red; });',
    '@custom-variant no-semicolon (&:hover)',
  ]) {
    expect(() => parseCssxCustomVariant(source, 0), source).toThrow();
  }
});
