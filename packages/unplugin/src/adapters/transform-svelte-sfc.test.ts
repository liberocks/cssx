import { serializeCss } from '@cssxio/compiler';
import { expect, it } from 'vitest';

import { sourceOriginAtOffset } from '../source-map/source-origin-at-offset';
import { transformCssxModule } from '../transforms/transform';
import {
  addBindingNames,
  importedCssxApi,
  injectSvelteStyleImports,
  svelteTemplateWrapper,
  svelteCssxBindings,
  transformSvelteSfcModule,
  visitTemplateNode,
} from './transform-svelte-sfc';

it('transforms CSSX APIs in Svelte scripts and imported sx calls in template expressions', async () => {
  const source = `<script lang="ts">
import * as cssx from '@cssxio/cssx';
import { sx as utility } from '@cssxio/cssx';
import { onMount } from 'svelte';
const styles = cssx.create({ button: 'rounded px-4' });
const button = cssx.variants({
  base: 'inline-flex',
  variants: { active: { true: 'bg-blue-600', false: 'bg-gray-100' } },
});
const active = true;
</script>
<button class={cssx.props(styles.button, button({ active })).className}>
  <span class={utility('text-sm', active && 'font-semibold')}>CSSX</span>
</button>`;

  const result = await transformCssxModule(source, '/project/Button.svelte');
  const css = serializeCss(result?.rules ?? []);

  expect(result).not.toBeNull();
  expect(result?.code).toContain('<script lang="ts">');
  expect(result?.code).toContain('<button class={cssx.props(styles.button, button({ active })).className}>');
  expect(result?.candidates).toMatchObject({
    rounded: expect.any(String),
    'px-4': expect.any(String),
    'inline-flex': expect.any(String),
    'bg-blue-600': expect.any(String),
    'bg-gray-100': expect.any(String),
    'text-sm': expect.any(String),
    'font-semibold': expect.any(String),
  });
  expect(css).toContain('padding-left:calc(0.25rem * 4)');
  expect(css).toContain('padding-right:calc(0.25rem * 4)');
  expect(css).toContain('font-weight:600');
  expect(result?.origins['font-semibold']).toMatchObject({ line: 12 });
});

it('transforms template sx calls only when the imported CSSX binding is not shadowed', async () => {
  const source = `<script>
import { sx } from '@cssxio/cssx';
const rows = [];
</script>
{#each rows as sx}
  <p class={sx('p-4')}>Local sx</p>
{/each}
<p class={sx('p-2')}>Imported sx</p>`;

  const result = await transformSvelteSfcModule(source, '/project/Scope.svelte', {}, transformCssxModule);

  expect(result?.candidates).toHaveProperty('p-2');
  expect(result?.candidates).not.toHaveProperty('p-4');
  expect(result?.code).toContain(`class={sx('p-4')}`);
  expect(result?.code).not.toContain(`class={sx('p-2')}`);
});

it('supports Svelte await, snippet, const, and component slot scopes', async () => {
  const source = `<script>
import { sx } from '@cssxio/cssx';
const promise = Promise.resolve('value');
</script>
{#if true}
  {@const sx = local}
  <p class={sx('p-4')}>const</p>
{/if}
{#await promise then sx}<p class={sx('mt-4')} />{/await}
{#snippet card(sx)}<p class={sx('rounded')} />{/snippet}
<Widget let:sx><p class={sx('text-lg')} /></Widget>
<p class={sx('p-2')}>CSSX</p>`;

  const result = await transformSvelteSfcModule(source, '/project/Scopes.svelte', {}, transformCssxModule);

  expect(result?.candidates).toHaveProperty('p-2');
  expect(result?.candidates).not.toHaveProperty('p-4');
  expect(result?.candidates).not.toHaveProperty('mt-4');
  expect(result?.candidates).not.toHaveProperty('rounded');
  expect(result?.candidates).not.toHaveProperty('text-lg');
});

it('recognizes array and object destructuring bindings in each-block scopes', async () => {
  const source = `<script>
import { sx, props } from '@cssxio/cssx';
const rows = [];
</script>
{#each rows as [sx, , ...rest]}
  <p class={sx('p-4')} />
  <p class={rest('mt-4')} />
{/each}
{#each rows as { props, ...otherProps }}
  <p class={props('p-6')} />
  <p class={otherProps('font-bold')} />
{/each}
{#each rows as [sx = fallback], index}
  <p class={sx('rounded')}>{index}</p>
{/each}
<Widget class={sx('p-8')} let:slot><span>{slot}</span></Widget>
<p class={sx('p-2')}>CSSX</p>`;

  const result = await transformSvelteSfcModule(source, '/project/Destructuring.svelte', {}, transformCssxModule);

  expect(result?.candidates).toHaveProperty('p-2');
  expect(result?.candidates).not.toHaveProperty('p-4');
  expect(result?.candidates).not.toHaveProperty('mt-4');
  expect(result?.candidates).not.toHaveProperty('p-6');
  expect(result?.candidates).not.toHaveProperty('font-bold');
  expect(result?.candidates).not.toHaveProperty('rounded');
  expect(result?.candidates).toHaveProperty('p-8');
});

it('routes template props calls through a collision-free script probe and remaps template origins', async () => {
  const source = `<script>
import { props, sx } from '@cssxio/cssx';
const __cssxSvelteTemplateProbe = true;
</script>
<p class={props('p-4').className} />
<p class={props('text-lg').className} />
<p class={sx('rounded')} />
<p class={sx('font-bold')} />`;

  const transform = async (moduleCode: string, id: string) => {
    if (!id.endsWith('.cssx-svelte-script.ts')) {
      return null;
    }
    const callOffset = moduleCode.indexOf("props('p-4')", moduleCode.indexOf('__cssxSvelteTemplateProbe_'));
    return {
      code: moduleCode.slice(0, moduleCode.indexOf('\nconst __cssxSvelteTemplateProbe_')),
      rules: [],
      candidates: { 'p-4': 's0x-probe' },
      composites: {},
      atomicClasses: [],
      origins: { 'p-4': sourceOriginAtOffset(moduleCode, callOffset) },
      cssOnlySignature: '',
    };
  };
  const result = await transformSvelteSfcModule(source, '/project/Probe.svelte', {}, transform);

  expect(result?.candidates).toHaveProperty('p-4');
  expect(result?.origins['p-4']?.line).toBe(4);
  expect(result?.code).toContain('const __cssxSvelteTemplateProbe = true;');
  expect(result?.code).not.toContain('const __cssxSvelteTemplateProbe_ =');
});

it('skips CSSX transforms that return null for script and template expressions', async () => {
  const source = `<script>import { sx } from '@cssxio/cssx';</script><p class={sx('p-4')} />`;
  const result = await transformSvelteSfcModule(source, '/project/Skipped.svelte', {}, async () => null);

  expect(result).toBeNull();
});

it('handles malformed binding nodes and unknown CSSX callees defensively', () => {
  const bindings = svelteCssxBindings(
    {
      type: 'Program',
      body: [
        { type: 'ImportDeclaration', source: { value: 'other' }, specifiers: [] },
        {
          type: 'ImportDeclaration',
          source: { value: '@cssxio/cssx' },
          specifiers: [
            { type: 'ImportNamespaceSpecifier', local: { name: 'cssx' } },
            { type: 'ImportSpecifier', imported: { name: 'sx' }, local: { name: 'utility' } },
            { type: 'ImportSpecifier', imported: { name: 'props' }, local: { name: 'compose' } },
            { type: 'ImportSpecifier', imported: { name: 'create' }, local: { name: 'create' } },
            { type: 'ImportSpecifier', imported: null, local: { name: 'unknown' } },
            { type: 'ImportDefaultSpecifier', local: { name: 'defaultCssx' } },
            null,
          ],
        },
      ],
    },
    '@cssxio/cssx',
  );
  const shadowed = new Set(['utility']);

  expect([...bindings.namedSx]).toEqual(['utility']);
  expect([...bindings.namedProps]).toEqual(['compose']);
  expect([...bindings.namespaces]).toEqual(['cssx']);
  expect(importedCssxApi(undefined, shadowed, bindings)).toBeUndefined();
  expect(importedCssxApi({ type: 'Identifier', name: 'utility' }, shadowed, bindings)).toBeUndefined();
  expect(importedCssxApi({ type: 'Identifier', name: 'compose' }, shadowed, bindings)).toBe('props');
  expect(
    importedCssxApi(
      {
        type: 'MemberExpression',
        computed: true,
        object: { type: 'Identifier', name: 'cssx' },
        property: { type: 'Identifier', name: 'sx' },
      },
      shadowed,
      bindings,
    ),
  ).toBeUndefined();
  expect(
    importedCssxApi(
      {
        type: 'MemberExpression',
        computed: false,
        object: { type: 'Identifier', name: 'cssx' },
        property: { type: 'Identifier', name: 'sx' },
      },
      shadowed,
      bindings,
    ),
  ).toBe('sx');
  expect(
    importedCssxApi(
      {
        type: 'MemberExpression',
        computed: false,
        object: { type: 'Identifier', name: 'cssx' },
        property: { type: 'Identifier', name: 'create' },
      },
      shadowed,
      bindings,
    ),
  ).toBeUndefined();
});

it('guards incomplete Svelte nodes and builds aliases for template probes', () => {
  const bindings = {
    namedSx: new Set(['utility']),
    namedProps: new Set(['compose']),
    namespaces: new Set(['cssx']),
  };
  const calls: Array<{ api: 'sx' | 'props'; start: number; end: number; code: string }> = [];

  visitTemplateNode(
    {
      type: 'SnippetBlock',
      parameters: undefined,
      body: {
        type: 'CallExpression',
        callee: { type: 'Identifier', name: 'utility' },
      },
    },
    new Set(),
    bindings,
    calls,
  );
  addBindingNames({ type: 'ObjectPattern', properties: [null] }, new Set());
  addBindingNames({ type: 'VariableDeclaration', declarations: [null] }, new Set());
  addBindingNames({ type: 'Unknown' }, new Set());

  expect(calls).toEqual([]);
  expect(
    svelteTemplateWrapper(
      { api: 'sx', start: 0, end: 0, code: '' },
      { namedSx: new Set(['utility']), namedProps: new Set(['compose']), namespaces: new Set() },
      '@cssxio/cssx',
    ),
  ).toContain('import { sx as utility, props as compose }');
  expect(
    svelteTemplateWrapper(
      { api: 'sx', start: 0, end: 0, code: '' },
      { namedSx: new Set(), namedProps: new Set(), namespaces: new Set(['cssx']) },
      '@cssxio/cssx',
    ),
  ).toContain('import * as cssx');
});

it('transforms module and instance script declarations and retains their original utility locations', async () => {
  const source = `<script module>
import { create } from '@cssxio/cssx';
export const shared = create({ shared: 'text-lg' });
</script>
<script>
import * as cssx from '@cssxio/cssx';
export const local = cssx.create({ local: 'p-4' });
</script>
<p class={shared.shared.className + local.local.className} />`;

  const result = await transformSvelteSfcModule(source, '/project/Scripts.svelte', {}, transformCssxModule);

  expect(result?.candidates).toHaveProperty('text-lg');
  expect(result?.candidates).toHaveProperty('p-4');
  expect(result?.origins['text-lg']).toMatchObject({ line: 2 });
  expect(result?.origins['p-4']).toMatchObject({ line: 6 });
});

it('leaves ordinary Svelte classes and Svelte files without CSSX imports alone', async () => {
  const noImport = '<div class="p-4">Caller-owned class</div>';
  await expect(
    transformSvelteSfcModule(noImport, '/project/Plain.svelte', {}, transformCssxModule),
  ).resolves.toBeNull();
});

it('injects Vite chunk stylesheet imports into a Svelte script, creating a module script when needed', async () => {
  await expect(injectSvelteStyleImports('<button>CSSX</button>', [])).resolves.toBe('<button>CSSX</button>');

  await expect(injectSvelteStyleImports('<button>CSSX</button>', ['import "virtual:cssx-global.css";'])).resolves.toBe(
    '<script module>\nimport "virtual:cssx-global.css";\n</script>\n<button>CSSX</button>',
  );

  await expect(
    injectSvelteStyleImports('<script>const ready = true;</script><button>{ready}</button>', [
      'import "virtual:cssx-global.css";',
    ]),
  ).resolves.toContain('<script>import "virtual:cssx-global.css";\nconst ready = true;</script>');
});
