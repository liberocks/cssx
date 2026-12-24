import { beforeEach, describe, expect, it, vi } from 'vitest';

import { compileCssxStylesheet } from './compile-cssx-stylesheet';
import { loadNativeAnalyzer } from './load-native-analyzer';

vi.mock('./load-native-analyzer', () => ({ loadNativeAnalyzer: vi.fn() }));

describe('compileCssxStylesheet', () => {
  beforeEach(() => {
    vi.mocked(loadNativeAnalyzer).mockReturnValue(undefined);
  });

  it('merges source modules deterministically and creates origin mappings', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/z.ts',
          candidates: { 'p-4': 'padding', 'text-red-500': 'color' },
          origins: { 'p-4': { line: 1, column: 4 } },
        },
        {
          id: '/a.ts',
          candidates: { 'p-4': 'ignored', 'bg-blue-500': 'background' },
          origins: { 'p-4': { line: 9, column: 9 }, 'bg-blue-500': { line: 3, column: 2 } },
          composites: { composite: ['padding', 'color'] },
        },
      ],
      undefined,
      'app',
    );

    expect(stylesheet.css).toContain('.ignored,.padding{');
    expect(stylesheet.css).toContain('.color,.composite{');
    expect(stylesheet.css).toContain('.background{');
    expect(stylesheet.css).toMatch(/^@layer app\{/);
    expect(stylesheet.map?.sources).toEqual(['<external>/a.ts', '<external>/z.ts']);
    expect(stylesheet.map?.mappings).not.toBe('');
  });

  it('keeps every source location when one generated class is shared across modules', async () => {
    const root = process.cwd();
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: `${root}/src/first.tsx`,
          candidates: { 'p-4': 'shared' },
          origins: { 'p-4': { line: 2, column: 7 } },
        },
        {
          id: `${root}/packages/ui/card.tsx`,
          candidates: { 'p-4': 'shared' },
          origins: { 'p-4': { line: 8, column: 3 } },
        },
      ],
      undefined,
      undefined,
      true,
      undefined,
      false,
    );

    expect(stylesheet.map?.sources).toEqual(['packages/ui/card.tsx', 'src/first.tsx']);
    expect(stylesheet.map?.mappings.split(',')).toHaveLength(2);
  });

  it('deduplicates repeated source map contributors at the same location', async () => {
    const id = `${process.cwd()}/src/reused.tsx`;
    const source = {
      id,
      candidates: { 'p-4': 'shared' },
      origins: { 'p-4': { line: 3, column: 8 } },
    };
    const stylesheet = await compileCssxStylesheet(
      [source, source],
      undefined,
      undefined,
      true,
      undefined,
      false,
      undefined,
    );

    expect(stylesheet.map?.sources).toEqual(['src/reused.tsx']);
    expect(stylesheet.map?.mappings).not.toBe('');
  });

  it('emits selectors for the same utility when independent modules assign different scoped classes', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/one.ts',
          candidates: { 'border-x-2': 'shared edge-one' },
          atomicClasses: ['shared', 'edge-one'],
        },
        {
          id: '/two.ts',
          candidates: { 'border-x-2': 'shared edge-two' },
          atomicClasses: ['shared', 'edge-two'],
        },
        {
          id: '/three.ts',
          candidates: { 'border-x-2': 'shared edge-three' },
          atomicClasses: ['shared', 'edge-three'],
        },
        {
          id: '/four.ts',
          candidates: { 'border-x-2': 'shared edge-one' },
          atomicClasses: ['shared', 'edge-one'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toMatch(/\.edge-one,\.edge-three,\.edge-two\{border-right-width:/);
  });

  it('orders project-defined utilities after built-ins inside the configured CSS layer', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/app.tsx', candidates: { 'p-4': 'spacing', 'scrollbar-hidden': 'scrollbar' } }],
      '@utility scrollbar-hidden { scrollbar-width: none; &::-webkit-scrollbar { display: none; } }',
      'app',
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toMatch(/^@layer app\{/);
    expect(stylesheet.css.indexOf('.spacing{')).toBeLessThan(stylesheet.css.indexOf('.scrollbar{'));
    expect(stylesheet.css).toContain('.scrollbar{scrollbar-width:none;}');
    expect(stylesheet.css).toContain('.scrollbar::-webkit-scrollbar{display:none;}');
  });

  it('uses composite metadata when scoped class lists have different atom counts for one utility', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/atoms.ts',
          candidates: { 'text-base': 'font-size line-height' },
          atomicClasses: ['font-size', 'line-height'],
        },
        {
          id: '/composite.ts',
          candidates: { 'text-base': 'composite-text' },
          composites: { 'composite-text': ['font-size', 'line-height'] },
          atomicClasses: ['font-size', 'line-height'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.composite-text,.font-size{font-size:1rem;}');
    expect(stylesheet.css).toContain('.composite-text,.line-height{line-height:calc(1.5 / 1);}');
  });

  it('keeps singleton optimizer references equivalent to multi-atom references for one utility', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/atoms.ts',
          candidates: { 'text-sm': 'font-size line-height' },
          atomicClasses: ['font-size', 'line-height'],
        },
        {
          id: '/single.ts',
          candidates: { 'text-sm': 'single-text-size' },
          atomicClasses: ['single-text-size'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.font-size,.single-text-size{font-size:');
    expect(stylesheet.css).toContain('.line-height,.single-text-size{line-height:');
  });

  it('keeps composite selectors when a singleton mapping wins candidate ordering', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/a-single.ts',
          candidates: { 'text-sm': 'single-text-size' },
          atomicClasses: ['single-text-size'],
        },
        {
          id: '/z-composite.ts',
          candidates: { 'text-sm': 'font-size line-height' },
          composites: { 'composite-text-size': ['font-size', 'line-height'] },
          atomicClasses: ['font-size', 'line-height'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.composite-text-size,.font-size,.line-height,.single-text-size{font-size:');
    expect(stylesheet.css).toContain('line-height:calc(1.25 / 0.875);');
  });

  it('handles overlapping classes across single and multi-atom references', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/a-primary.ts',
          candidates: { 'text-sm': 'shared', 'border-x-2': 'shared edge' },
          atomicClasses: ['shared', 'edge'],
        },
        {
          id: '/z-alternate.ts',
          candidates: { 'text-sm': 'shared line-height', 'border-x-2': 'shared' },
          atomicClasses: ['shared', 'line-height'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.line-height,.shared{font-size:');
    expect(stylesheet.css).toContain('.edge,.line-height,.shared{border-right-width:');
  });

  it('stops traversing candidate aliases when independently compiled references form a cycle', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/a.ts',
          candidates: { 'text-sm': 'shared', 'text-base': 'alternate' },
          atomicClasses: ['shared', 'alternate'],
        },
        {
          id: '/b.ts',
          candidates: { 'text-sm': 'alternate', 'text-base': 'shared' },
          atomicClasses: ['shared', 'alternate'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.alternate,.shared{font-size:');
    expect(stylesheet.css).toContain('.alternate,.shared{font-size:1rem;line-height:calc(1.5 / 1);}');
    expect(stylesheet.css).toContain('.alternate,.shared{font-size:0.875rem;');
  });

  it('does not infer aliases when both multi-atom mappings have different sizes', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: '/a-primary.ts',
          candidates: { transition: 'first middle last' },
          atomicClasses: ['first', 'middle', 'last'],
        },
        {
          id: '/z-alternate.ts',
          candidates: { transition: 'alternate-first alternate-last' },
          atomicClasses: ['alternate-first', 'alternate-last'],
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.first{');
    expect(stylesheet.css).not.toContain('.alternate-first');
  });

  it('handles empty output, optional layers, and disabled preflight', async () => {
    const defaults = await compileCssxStylesheet([]);
    const layered = await compileCssxStylesheet([], undefined, 'app');
    const noPreflight = await compileCssxStylesheet([], undefined, 'app', true, undefined, false);

    expect(defaults.css).toContain('body{margin:0;line-height:inherit}');
    expect(layered.css).toMatch(/^@layer app\{/);
    expect(noPreflight.css).toBe('');
  });

  it('omits source maps when disabled or source locations are unavailable', async () => {
    const noMap = await compileCssxStylesheet(
      [{ id: '/app.ts', candidates: { 'p-4': 'padding' } }],
      undefined,
      undefined,
      false,
    );
    const missingOrigin = await compileCssxStylesheet([{ id: '', candidates: { 'p-4': 'padding' } }]);

    expect(noMap.css).toContain('.padding{');
    expect(noMap.map).toBeUndefined();
    expect(missingOrigin.map).toBeUndefined();
  });

  it('removes terminal utility semicolons only when the native analyzer is available without maps', async () => {
    vi.mocked(loadNativeAnalyzer).mockReturnValue({ findCssxCalls: () => [] });
    const compact = await compileCssxStylesheet(
      [{ id: '/compact.ts', candidates: { 'p-4': 's0' } }],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );
    const mapped = await compileCssxStylesheet([{ id: '/mapped.ts', candidates: { 'p-4': 's0' } }]);

    expect(compact.css).toContain('.s0{padding:calc(0.25rem * 4)}');
    expect(compact.css).not.toContain('.s0{padding:calc(0.25rem * 4);}');
    expect(mapped.css).toContain('.s0{padding:calc(0.25rem * 4);}');
    expect(mapped.map?.mappings).not.toBe('');
  });

  it('aggregates proven precompiled modules without invoking the utility compiler', async () => {
    const module = {
      id: '/page.tsx',
      candidates: { '[display:flex]': 's0x' },
      composites: {},
      precompiledCss: '.s0x{display:flex;}',
    };
    const stylesheet = await compileCssxStylesheet([module], undefined, 'app', false);
    const unlayered = await compileCssxStylesheet([module], undefined, undefined, false, undefined, false);

    expect(stylesheet.css).toMatch(/^@layer app\{/);
    expect(stylesheet.css).toContain('.s0x{display:flex;}');
    expect(stylesheet.css.match(/@layer app\{/g)).toHaveLength(1);
    expect(stylesheet.map).toBeUndefined();
    expect(unlayered.css).toBe('.s0x{display:flex;}');
  });

  it('rejects conflicting composite aliases', async () => {
    await expect(
      compileCssxStylesheet([
        { id: 'one.ts', candidates: {}, composites: { shared: ['one'] } },
        { id: 'two.ts', candidates: {}, composites: { shared: ['two'] } },
      ]),
    ).rejects.toThrow('CSSX composite class collision');
  });

  it('keeps composite-only modules out of the precompiled empty path', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/composite.ts', candidates: {}, composites: { alias: ['s0x'] }, atomicClasses: ['s0x'] }],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toBe('');
  });

  it('applies the consumer theme to package CSS variables in inline and reference modes', async () => {
    const packageModule = {
      id: 'package:000000:@fixture/ui@1.0.0',
      candidates: {},
      packageThemeTokens: { '--color-brand': 'blue' },
      precompiledCss: '.ui-button{color:var(--color-brand);}',
    };
    const inlineTheme = await compileCssxStylesheet(
      [packageModule],
      '@theme { --color-brand: tomato; }',
      undefined,
      false,
      undefined,
      false,
    );
    const referenceTheme = await compileCssxStylesheet(
      [packageModule, { id: 'app.tsx', candidates: { 'p-4': 'padding' } }],
      '@theme reference { --color-brand: tomato; }',
      undefined,
      false,
      undefined,
      false,
    );

    expect(inlineTheme.css).toContain(':root{--color-brand:tomato}');
    expect(inlineTheme.css).toContain('.ui-button{color:var(--color-brand);}');
    expect(referenceTheme.css).toContain('--color-brand:tomato');
    expect(referenceTheme.css).toContain('.ui-button{color:var(--color-brand);}');
  });

  it('prunes unused static theme variables and retains dependencies used by compiled CSS', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: 'app.tsx', candidates: { 'text-brand': 'brand' } }],
      '@theme static { --color-brand: var(--color-base); --color-base: tomato; --color-unused: #123456; }',
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain(':root{--color-base:tomato;--color-brand:var(--color-base)}');
    expect(stylesheet.css).not.toContain('--color-unused');
    expect(stylesheet.css).toContain('color:var(--color-brand)');
  });

  it('deduplicates byte-identical precompiled artifacts before emitting the stylesheet', async () => {
    const css = '.ui-button{color:red;}';
    const stylesheet = await compileCssxStylesheet(
      [
        { id: 'package:000000:@fixture/ui@1.0.0', candidates: {}, precompiledCss: css },
        { id: 'package:000001:@fixture/ui-copy@1.0.0', candidates: {}, precompiledCss: css },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css.match(/\.ui-button\{/g)).toHaveLength(1);
  });

  it('rejects conflicting package token defaults and generated class signatures', async () => {
    await expect(
      compileCssxStylesheet([
        { id: 'package:000000:@fixture/one@1.0.0', candidates: {}, packageThemeTokens: { '--color-brand': 'blue' } },
        { id: 'package:000001:@fixture/two@1.0.0', candidates: {}, packageThemeTokens: { '--color-brand': 'red' } },
      ]),
    ).rejects.toThrow('conflicting token "--color-brand"');

    await expect(
      compileCssxStylesheet([
        {
          id: 'package:000000:@fixture/one@1.0.0',
          candidates: {},
          packageClassSignatures: { 'ui-button': 'a'.repeat(64) },
        },
        {
          id: 'package:000001:@fixture/two@1.0.0',
          candidates: {},
          packageClassSignatures: { 'ui-button': 'b'.repeat(64) },
        },
      ]),
    ).rejects.toThrow('generated class collision for ".ui-button"');
  });

  it('allows package module metadata to reference a class generated in that same module', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        {
          id: 'package:000000:@fixture/ui@1.0.0',
          candidates: { 'p-4': 'ui-button' },
          packageClassSignatures: { 'ui-button': 'a'.repeat(64) },
          precompiledCss: '.ui-button{padding:1rem;}',
        },
      ],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.ui-button{padding:1rem;}');
  });

  it('rejects package CSS when the consumer uses a prefixed theme', async () => {
    await expect(
      compileCssxStylesheet(
        [
          {
            id: 'package:000000:@fixture/ui@1.0.0',
            candidates: {},
            packageThemeTokens: { '--color-brand': 'blue' },
            precompiledCss: '.ui-button{color:var(--color-brand);}',
          },
        ],
        '@theme prefix(app) { --color-brand: tomato; }',
        undefined,
        false,
        undefined,
        false,
      ),
    ).rejects.toThrow('prefixed consumer themes are not supported');
  });

  it('diagnoses package theme tokens missing from the consumer theme', async () => {
    await expect(
      compileCssxStylesheet([
        {
          id: 'package:000000:@fixture/ui@1.0.0',
          candidates: {},
          packageThemeTokens: { '--color-brand': 'blue' },
          precompiledCss: '.ui-button{color:var(--color-brand);}',
        },
      ]),
    ).rejects.toThrow('consumer theme is missing required token "--color-brand"');
  });

  it('diagnoses a source-generated class that collides with a package selector', async () => {
    await expect(
      compileCssxStylesheet([
        {
          id: 'package:000000:@fixture/ui@1.0.0',
          candidates: {},
          packageClassSignatures: { 'ui-shared': 'a'.repeat(64) },
          precompiledCss: '.ui-shared{color:red;}',
        },
        { id: 'app.tsx', candidates: { 'p-4': 'ui-shared' } },
      ]),
    ).rejects.toThrow('source module "app.tsx" collides with package class ".ui-shared"');
  });

  it('uses the precompiled path for a single empty source module', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/empty.ts', candidates: {} }],
      undefined,
      'app',
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toBe('');
  });

  it('uses provided atomic class metadata during stylesheet compilation', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/atomic.ts', candidates: { 'p-4': 's0x' }, atomicClasses: ['s0x'] }],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.s0x{');
  });
});

it('compiles development markup using the same authored tokens as the stylesheet', async () => {
  const { transformCssxModule } = await import('./transform-cssx-module');
  const source = `
    import { create, props, sx } from '@cssxio/cssx';
    const styles = create({ base: 'size-4 p-4', override: 'w-2 px-2' });
    export const className = sx('p-2 p-4 hover:bg-blue-600');
    export const composed = props(styles.base, styles.override);
  `;
  const transformed = await transformCssxModule(source, '/app/demo.ts', { mode: 'development' }, undefined, {
    compileCss: false,
  });
  expect(transformed?.code).toContain('"p-4 hover:bg-blue-600"');
  for (const className of ['size-4', 'p-4', 'w-2', 'px-2']) {
    expect(transformed?.code).toContain(className);
  }
  const stylesheet = await compileCssxStylesheet(
    [{ id: '/app/demo.ts', candidates: transformed!.candidates }],
    undefined,
    undefined,
    false,
    undefined,
    false,
    '/app',
    true,
  );
  expect(stylesheet.css).toContain('.hover\\:bg-blue-600:hover');
  for (const classNames of Object.values(transformed!.candidates)) {
    for (const className of classNames.split(/\s+/).filter((value) => value.startsWith('cssx-dev-atom-'))) {
      expect(stylesheet.css).toContain(`.${className}{`);
    }
  }
});
