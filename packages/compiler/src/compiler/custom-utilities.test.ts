import { expect, it } from 'vitest';

import { compileStyleMap } from '../composition/compile-style-map';
import { compileUtilities } from './compile-utilities';

const scrollbarTheme = `
@utility scrollbar-hidden {
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
}
`;

it('compiles a named utility with built-ins in an explicit style map', async () => {
  const result = await compileStyleMap({ panel: 'scrollbar-hidden p-4' }, { theme: scrollbarTheme });
  const css = result.rules.map(({ css: rule }) => rule).join('');

  expect(result.candidates.panel).toEqual(['scrollbar-hidden', 'p-4']);
  expect(result.styles.panel?.c).toBeTruthy();
  expect(css).toContain('scrollbar-width:none;');
  expect(css).toContain('::-webkit-scrollbar{display:none;}');
  expect(css).toContain('padding:calc(0.25rem * 4);');

  const ordered = await compileUtilities(
    ['p-4', 'scrollbar-hidden'],
    (candidate) => candidate.replaceAll('-', '_'),
    scrollbarTheme,
  );
  expect(ordered.css.indexOf('.p_4{')).toBeLessThan(ordered.css.indexOf('.scrollbar_hidden{'));
});

it('supports variants on custom utilities and emits each nested selector atom', async () => {
  const classes: Record<string, string> = {
    'hover:scrollbar-hidden': 'hover-root hover-scrollbar',
    'md:scrollbar-hidden': 'md-root md-scrollbar',
  };
  const result = await compileUtilities(
    ['hover:scrollbar-hidden', 'md:scrollbar-hidden'],
    (candidate) => classes[candidate]!,
    scrollbarTheme,
  );

  expect(result.css).toContain('.hover-root:hover{scrollbar-width:none;}');
  expect(result.css).toContain('.hover-scrollbar:hover::-webkit-scrollbar{display:none;}');
  expect(result.css).toContain('@media (width >= 48rem){.md-root{scrollbar-width:none;}}');
  expect(result.css).toContain('@media (width >= 48rem){.md-scrollbar::-webkit-scrollbar{display:none;}}');
});

it('compiles custom selector variants through explicit style maps and keeps structural markers literal', async () => {
  const theme = '@custom-variant data-open (&:where([data-state="open"]));';
  const result = await compileStyleMap(
    {
      direct: 'data-open:text-red-500',
      group: 'group group-data-open:text-blue-500',
      peer: 'peer peer-data-open:dark:focus:text-green-500',
    },
    { theme },
  );
  const css = result.rules.map(({ css: rule }) => rule).join('');

  expect(css).toContain(':where([data-state="open"])');
  expect(css).toContain(':where(.group:where([data-state="open"]))');
  expect(css).toContain(':where(.peer:where([data-state="open"]))');
  expect(css).toContain('@media (prefers-color-scheme: dark)');
  expect(css).toContain(':focus');
  expect(result.candidates.group).toContain('group');
  expect(result.candidates.peer).toContain('peer');
  expect(result.styles.group?.c).toBeTruthy();
  expect(result.styles.peer?.c).toBeTruthy();
});

it('gives explicit custom definitions precedence over a built-in with the same static name', async () => {
  const result = await compileUtilities(['block'], () => 'custom-block', '@utility block { display: inline-flex; }');

  expect(result.classes.block).toBe('custom-block');
  expect(result.css).toBe('.custom-block{display:inline-flex;}');
});

it('resolves simple theme variable references for inline and reference output modes', async () => {
  const inline = await compileUtilities(
    ['brand-text'],
    () => 'brand-inline',
    '@theme { --color-brand: #123456; } @utility brand-text { color: var( --color-brand ); }',
  );
  const reference = await compileUtilities(
    ['brand-text'],
    () => 'brand-reference',
    '@theme prefix(app) { --color-brand: #123456; } @utility brand-text { color: var(--color-brand); }',
  );
  const external = await compileUtilities(
    ['external-text'],
    () => 'external-text',
    '@utility external-text { color: var(--external-color); }',
  );

  expect(inline.css).toContain('.brand-inline{color:#123456;}');
  expect(reference.css).toContain(':root{--app-color-brand:#123456}');
  expect(reference.css).toContain('.brand-reference{color:var(--app-color-brand);}');
  expect(external.css).toBe('.external-text{color:var(--external-color);}');
});

it('reports unknown, negative, and reserved structural utility uses deterministically', async () => {
  await expect(compileUtilities(['not-defined'], () => 'unknown')).rejects.toThrow(
    'CSSX cannot compile utility "not-defined".',
  );
  await expect(compileUtilities(['-scrollbar-hidden'], () => 'negative', scrollbarTheme)).rejects.toThrow(
    'CSSX cannot negate static custom utility "scrollbar-hidden".',
  );
  await expect(compileUtilities(['group'], () => 'group-class', '@utility group { display: block; }')).rejects.toThrow(
    'CSSX @utility "group" at 1:1: structural utility names cannot be redefined.',
  );
});

it('applies the important modifier to every custom declaration atom', async () => {
  const result = await compileUtilities(
    ['!scrollbar-hidden'],
    () => 'important-root important-scrollbar',
    scrollbarTheme,
  );
  const existingImportant = await compileUtilities(
    ['!important-existing'],
    () => 'important-existing',
    '@utility important-existing { color: red !important; }',
  );

  expect(result.css).toContain('.important-root{scrollbar-width:none !important;}');
  expect(result.css).toContain('.important-scrollbar::-webkit-scrollbar{display:none !important;}');
  expect(existingImportant.css).toBe('.important-existing{color:red !important;}');
});
