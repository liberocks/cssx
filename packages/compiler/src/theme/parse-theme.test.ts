import { describe, expect, it } from 'vitest';

import { parseCssxUtility } from './parse-cssx-utility';
import { parseTheme } from './parse-theme';

describe('parseTheme', () => {
  it('merges declarations with defaults and returns one immutable default snapshot', () => {
    const first = parseTheme();
    const second = parseTheme('');
    const custom = parseTheme('@theme { --spacing: 2px; --color-brand: #123456; }');

    expect(first).toBe(second);
    expect(Object.isFrozen(first.tokens)).toBe(true);
    expect(Object.isFrozen(first.keyframes)).toBe(true);
    expect(custom.tokens['--spacing']).toBe('2px');
    expect(custom.tokens['--color-brand']).toBe('#123456');
    expect(custom.tokens['--color-red-500']).toBe('oklch(63.71% 0.237 25.331)');
  });

  it('applies namespace and full resets in declaration order', () => {
    const namespaceReset = parseTheme('@theme { --color-*: initial; --color-brand: #123456; }');
    expect(namespaceReset.tokens['--color-red-500']).toBeUndefined();
    expect(namespaceReset.tokens['--color-brand']).toBe('#123456');
    expect(namespaceReset.tokens['--spacing']).toBe('0.25rem');

    const fullReset = parseTheme('@theme { --*: initial; --spacing: 2px; } @theme { --color-brand: var(--spacing); }');
    expect(fullReset.tokens['--color-red-500']).toBeUndefined();
    expect(fullReset.tokens['--spacing']).toBe('2px');
    expect(fullReset.tokens['--color-brand']).toBe('var(--spacing)');
    expect(() => parseTheme('@theme { --color-*: red; }')).toThrow('must use initial');
  });

  it('rejects oversized input, general stylesheet rules, and malformed declarations', () => {
    expect(() => parseTheme('body { color: red; }')).toThrow('only accepts @theme');
    expect(() => parseTheme('@theme { color: red; }')).toThrow('Invalid CSSX @theme declaration');
    expect(() => parseTheme('@theme { invalid }')).toThrow('Invalid CSSX @theme declaration');
    expect(() => parseTheme('@theme { --font-demo: calc(1px; }')).toThrow('Invalid CSSX @theme declaration');
    expect(() => parseTheme('@theme { --font-demo: "open; }')).toThrow('Unterminated CSSX @theme block');
    expect(() => parseTheme('@theme { --color-brand: #123456; }'.repeat(4_000))).toThrow('128 KiB limit');
  });

  it('parses validated keyframes, balanced values, comments, and source-order overrides', () => {
    const theme = parseTheme(
      `/* before */ @theme { --font-demo: "Example Sans"; --shadow-demo: rgb(0 0 0 / .2); @keyframes fade { from { opacity: 0; } to { opacity: 1; } } } /* trailing */`,
    );
    expect(theme.tokens['--font-demo']).toBe('"Example Sans"');
    expect(theme.keyframes.fade).toContain('@keyframes fade');

    const escaped = parseTheme('@theme { --font-demo: "a\\"b"; }');
    expect(escaped.tokens['--font-demo']).toBe('"a\\"b"');
    expect(parseTheme('@theme { --spacing: 1px; } @theme { --spacing: 2px; }').tokens['--spacing']).toBe('2px');

    expect(() => parseTheme('/* unfinished')).toThrow('Unterminated CSSX theme comment');
    expect(() => parseTheme('@theme { --color-brand: #123456;')).toThrow('Unterminated CSSX @theme block');
    expect(() => parseTheme('@theme prefix(123) { --color-brand: #123456; }')).toThrow('Expected "{"');
    expect(() => parseTheme('@theme { @keyframes 123 { to { opacity: 1; } } }')).toThrow(
      'Invalid CSSX @keyframes name',
    );
    expect(() => parseTheme('@theme { @keyframes nope { body { color: red; } } }')).toThrow(
      'Invalid CSSX @keyframes selector',
    );
    expect(() => parseTheme('@theme { @keyframes fade }')).toThrow('Expected "{" after @keyframes fade');
    expect(() => parseTheme('@theme { @keyframes fade { to } }')).toThrow('Unterminated CSSX @keyframes fade');
    expect(() => parseTheme('@theme { @keyframes fade { to { opacity:; } } }')).toThrow(
      'Invalid CSSX @keyframes declaration',
    );
    expect(() => parseTheme('@theme { --color-brand: var(--color-base)); }')).toThrow(
      'Invalid CSSX @theme declaration',
    );
  });

  it('accepts consistent output modes and rejects conflicting modifiers', () => {
    const inline = parseTheme('@theme inline { --color-brand: #123456; } @theme inline { --spacing: 2px; }');
    expect(inline.mode).toBe('inline');
    expect(parseTheme('@theme reference { --color-brand: #123456; }').mode).toBe('reference');
    expect(parseTheme('@theme static { --color-brand: #123456; }').mode).toBe('static');
    expect(parseTheme('@theme prefix(app) { --color-brand: #123456; }').prefix).toBe('app');
    expect(() => parseTheme('@theme reference { --color-brand: #123456; } @theme static { --spacing: 2px; }')).toThrow(
      'conflicting output modes',
    );
  });

  it('parses frozen static utility definitions and one-level nested selectors', () => {
    const theme = parseTheme(`
      /* This comment contains a brace: } */
      @theme { --color-brand: #123456; }
      @utility scrollbar-hidden {
        /* Comments between declarations are ignored safely. */
        scrollbar-width: none;
        &::-webkit-scrollbar { display: none; }
      }
    `);

    expect(theme.tokens['--color-brand']).toBe('#123456');
    expect(theme.utilities?.['scrollbar-hidden']).toMatchObject({
      name: 'scrollbar-hidden',
      declarations: [
        { property: 'scrollbar-width', value: 'none' },
        { property: 'display', value: 'none', selectorSuffix: '::-webkit-scrollbar' },
      ],
      source: { line: 4, column: 7 },
    });
    expect(Object.isFrozen(theme.utilities)).toBe(true);
    expect(Object.isFrozen(theme.utilities?.['scrollbar-hidden'])).toBe(true);
    expect(Object.isFrozen(theme.utilities?.['scrollbar-hidden']?.declarations)).toBe(true);
    expect(Object.isFrozen(theme.utilities?.['scrollbar-hidden']?.declarations[0])).toBe(true);
  });

  it('parses and freezes project-defined selector variants with source locations', () => {
    const theme = parseTheme(`
      @theme { --color-brand: #123456; }
      @custom-variant /* comments may separate tokens */ data-open (&:where([data-state="open"]));
    `);

    expect(theme.customVariants?.['data-open']).toEqual({
      name: 'data-open',
      selector: '&:where([data-state="open"])',
      source: { line: 3, column: 7 },
    });
    expect(Object.isFrozen(theme.customVariants)).toBe(true);
    expect(Object.isFrozen(theme.customVariants?.['data-open'])).toBe(true);
    expect(Object.isFrozen(parseTheme().customVariants)).toBe(true);
  });

  it('reports duplicate and malformed custom variants at deterministic locations', () => {
    expect(() =>
      parseTheme('@custom-variant data-open (&[data-state=open]);\n@custom-variant data-open (&[data-open]);'),
    ).toThrow('CSSX @custom-variant "data-open" at 2:1: is defined more than once; the first definition is at 1:1.');
    expect(() => parseTheme('@custom-variant Upper (&:hover);')).toThrow(
      'CSSX @custom-variant "<invalid>" at 1:1: expected a lowercase static variant name.',
    );
    expect(() => parseTheme('@custom-variant hover (&[data-hover]);')).toThrow(
      'built-in variant names cannot be redefined',
    );
    expect(() =>
      parseTheme('@theme { --breakpoint-tablet: 50rem; }\n@custom-variant tablet (&[data-tablet]);'),
    ).toThrow('CSSX @custom-variant "tablet" at 2:1: configured breakpoint names cannot be redefined.');
    expect(() => parseTheme('@custom-variant novel &:hover;')).toThrow(
      'CSSX @custom-variant "novel" at 1:23: expected "(" before the selector template.',
    );
    expect(() => parseTheme('@custom-variant novel ();')).toThrow('the selector template must not be empty');
    expect(() => parseTheme('@custom-variant novel (:hover);')).toThrow('must contain exactly one real "&"');
    expect(() => parseTheme('@custom-variant novel (&:hover &);')).toThrow('must contain exactly one real "&"');
    expect(() => parseTheme('@custom-variant novel (&:hover, :focus);')).toThrow('selector lists are not supported');
    expect(() => parseTheme('@custom-variant novel (&:is(.ready)')).toThrow('unterminated selector template');
    expect(() => parseTheme('@custom-variant novel (&:hover)')).toThrow('expected ";" after the selector template');
    expect(() => parseTheme('@custom-variant novel (&:hover { color: red; });')).toThrow(
      'contains unsupported selector syntax',
    );
  });

  it('keeps quoted delimiters, escapes, functions and bracketed custom values intact', () => {
    const theme = parseTheme(String.raw`
      @utility literal-values {
        content: "a } ; \"quoted\"";
        background-image: /* Keep a declaration comment. */ url("data:image/svg+xml;utf8,{x}");
        --cssx-list: [one; two];
      }
    `);
    expect(theme.utilities?.['literal-values']?.declarations).toEqual([
      { property: 'content', value: String.raw`"a } ; \"quoted\""` },
      { property: 'background-image', value: '/* Keep a declaration comment. */ url("data:image/svg+xml;utf8,{x}")' },
      { property: '--cssx-list', value: '[one; two]' },
    ]);
    expect(parseTheme('@utility no-semicolon { color: red }').utilities?.['no-semicolon']?.declarations).toEqual([
      { property: 'color', value: 'red' },
    ]);
  });

  it('reports duplicate, malformed, empty and unsupported utility definitions at stable source locations', () => {
    expect(() => parseTheme('@utility example { color: red; }\n@utility example { color: blue; }')).toThrow(
      'CSSX @utility "example" at 2:1: is defined more than once; the first definition is at 1:1.',
    );
    expect(() => parseTheme('@utility Uppercase { color: red; }')).toThrow(
      'CSSX @utility "<invalid>" at 1:1: expected a lowercase static utility name.',
    );
    expect(() => parseTheme('@utility icon-* { content: "icon"; }')).toThrow(
      'CSSX @utility "icon" at 1:14: expected "{" after the utility name.',
    );
    expect(() => parseTheme('@import "utilities.css";')).toThrow(
      'CSSX theme input only accepts @theme and @utility blocks and @custom-variant declarations.',
    );
    expect(() => parseTheme('@utilityfoo { color: red; }')).toThrow(
      'CSSX theme input only accepts @theme and @utility blocks and @custom-variant declarations.',
    );
    expect(() => parseTheme('@utility example color: red;')).toThrow(
      'CSSX @utility "example" at 1:18: expected "{" after the utility name.',
    );
    expect(() => parseTheme('@utility example { }')).toThrow(
      'CSSX @utility "example" at 1:1: the definition must contain at least one declaration.',
    );
    expect(() => parseTheme('@utility example {\n  color red;\n}')).toThrow(
      'CSSX @utility "example" at 2:3: contains an invalid declaration "color red".',
    );
    expect(() => parseTheme('@utility example { @media (min-width: 40rem) { color: red; } }')).toThrow(
      'CSSX @utility "example" at 1:20: nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { &:hover { color: red; & > span { color: blue; } } }')).toThrow(
      'CSSX @utility "example" at 1:51: nested selectors can only be one level deep.',
    );
    expect(() => parseTheme('@utility example { { color: red; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { span & { color: red; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { &:hover@media { color: red; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { &:is(.one,.two) { color: red; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { &:hover<unsafe> { color: red; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { color: red; }\n@utility')).toThrow(
      'CSSX @utility "<invalid>" at 2:1: expected a lowercase static utility name.',
    );
  });

  it('rejects unsafe, unbalanced and unterminated utility input', () => {
    expect(() => parseTheme('@utility example { &::before, &::after { content: ">"; } }')).toThrow(
      'nested selectors must start with one "&"',
    );
    expect(() => parseTheme('@utility example { color: red; &:hover { } }')).toThrow(
      'nested selector rules must contain a declaration',
    );
    expect(() => parseTheme('@utility example { color: calc(1rem; }')).toThrow(
      'contains an unterminated string or unbalanced value',
    );
    expect(() => parseTheme('@utility example { color: "unterminated; }')).toThrow('has an unterminated block');
    expect(() => parseTheme('@utility example { color: red; /* unfinished')).toThrow(
      'contains an unterminated comment',
    );
    expect(() => parseCssxUtility('example', '/* unfinished', '/* unfinished', 0, 0)).toThrow(
      'contains an unterminated comment',
    );
    expect(() => parseCssxUtility('example', 'color: red /* unfinished', 'color: red /* unfinished', 0, 0)).toThrow(
      'contains an unterminated comment',
    );
    expect(() => parseCssxUtility('example', 'color: red);', 'color: red);', 0, 0)).toThrow(
      'contains an unmatched closing parenthesis',
    );
    expect(() => parseCssxUtility('example', 'color: red];', 'color: red];', 0, 0)).toThrow(
      'contains an unmatched closing bracket',
    );
    expect(() => parseCssxUtility('example', 'color: calc(1rem', 'color: calc(1rem', 0, 0)).toThrow(
      'contains an unterminated string or unbalanced value',
    );
    expect(() => parseCssxUtility('example', 'content: "open', 'content: "open', 0, 0)).toThrow(
      'contains an unterminated string or unbalanced value',
    );
    expect(() => parseCssxUtility('example', 'color: red }', 'color: red }', 0, 0)).toThrow(
      'contains an unexpected closing brace',
    );
    expect(() => parseTheme('@utility example { ; color: red; }')).not.toThrow();
    expect(() => parseTheme('@utility example { color: red; } body { color: blue; }')).toThrow(
      'only accepts @theme and @utility blocks and @custom-variant declarations',
    );
  });
});
