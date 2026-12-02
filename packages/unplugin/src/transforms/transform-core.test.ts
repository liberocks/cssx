import { serializeCss } from '@cssxio/compiler';
import { describe, expect, it } from 'vitest';

import { compileCssxStylesheet, transformCssxModule } from '..';
import { pluginFor } from '../adapters/plugin-for';
import { developmentPluginOptions } from '../core/options';
import { decodeFirstMapping } from '../source-map/decode-first-mapping';
import { transformRequired } from './transform-required';
import { source } from './transform-test-source';

describe('CSSX unplugin transform', () => {
  it('keeps development and production rendering semantics for variants and compositions', async () => {
    const source = `
      import * as cssx from '@cssxio/cssx';
      const styles = cssx.create({ root: 'flex p-4 bg-blue-500 dark:bg-slate-900', accent: 'px-4 hover:bg-red-500' });
      export const composed = cssx.props(styles.root, active && styles.accent);
      export const inline = cssx.sx('p-2', active ? 'text-white' : 'text-slate-900');
    `;
    const production = await transformCssxModule(source, '/project/styles.ts', { reusabilityBudget: 100 }, undefined, {
      compileCss: false,
    });
    const development = await transformCssxModule(
      source,
      '/project/styles.ts',
      developmentPluginOptions({ reusabilityBudget: 100 }),
      undefined,
      { compileCss: false },
    );
    const productionCss = await compileCssxStylesheet(
      [
        {
          id: '/project/styles.ts',
          candidates: production!.candidates,
          composites: production!.composites,
          atomicClasses: production!.atomicClasses,
        },
      ],
      undefined,
      undefined,
      false,
      'class',
      false,
    );
    const developmentCss = await compileCssxStylesheet(
      [
        {
          id: '/project/styles.ts',
          candidates: development!.candidates,
          composites: development!.composites,
          atomicClasses: development!.atomicClasses,
        },
      ],
      undefined,
      undefined,
      false,
      'class',
      false,
    );
    const normalizeSelectors = (css: string) =>
      css.replace(/([^{}]+)\{([^{}]*)\}/g, (_match, selectorText: string, declarations: string) => {
        const selectors: string[] = [];
        let selector = '';
        let nesting = 0;
        for (const character of selectorText) {
          if (character === ',' && nesting === 0) {
            selectors.push(selector.trim());
            selector = '';
          } else {
            selector += character;
            if (character === '(') {
              nesting++;
            }
            if (character === ')') {
              nesting--;
            }
          }
        }
        selectors.push(selector.trim());
        const normalized = selectors
          .map((value) => value.replace(/\.(?:s[0-9A-Za-z]+x|d[0-9a-z]+)\b/g, '.generated'))
          .filter((value, index, values) => values.indexOf(value) === index)
          .sort();
        return `${normalized.join(',')}{${declarations}}`;
      });

    expect(Object.keys(development!.candidates).sort()).toEqual(Object.keys(production!.candidates).sort());
    expect(Object.keys(development!.composites).length).toBeGreaterThan(0);
    expect(normalizeSelectors(developmentCss.css)).toBe(normalizeSelectors(productionCss.css));
    expect(normalizeSelectors(developmentCss.css)).toContain(':where(');
    expect(normalizeSelectors(developmentCss.css)).toContain(':hover');
  });

  it('returns transformed code and standalone CSS metadata', async () => {
    const result = await transformCssxModule(source, '/project/styles.ts');

    expect(result?.code).not.toContain('@cssxio/cssx');
    expect(serializeCss(result?.rules ?? [])).toContain('padding:calc(0.25rem * 5)');
    expect(result?.map?.sources).toEqual(['styles.ts']);
  });

  it('composes an incoming JavaScript source map through the CSSX transform', async () => {
    const result = await transformRequired(
      source,
      '/project/generated.ts',
      {},
      {
        version: 3,
        file: 'generated.ts',
        sources: ['original.ts'],
        names: [],
        sourcesContent: [source],
        mappings: 'AAAA',
      },
    );
    expect(result.map?.sources).toEqual(['original.ts']);
  });

  it('retains an empty CSSX metadata record when an import has no utility literals', async () => {
    const result = await transformRequired(
      "import * as cssx from '@cssxio/cssx'; export const value = cssx;",
      '/project/empty.ts',
    );

    expect(result.rules).toEqual([]);
    expect(result.candidates).toEqual({});
  });

  it('maps final utility fragments to their originating modules', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        { id: '/project/button.ts', candidates: { 'p-4': 'cssx-padding' } },
        { id: '/project/title.ts', candidates: { 'text-white': 'cssx-color' } },
      ],
      undefined,
      undefined,
      true,
      undefined,
      true,
      '/project',
    );

    expect(stylesheet.css).toContain('.cssx-padding');
    expect(stylesheet.css).toContain('.cssx-color');
    expect(stylesheet.map?.sources).toEqual(['button.ts', 'title.ts']);
    expect(stylesheet.map?.mappings).not.toBe('');
  });

  it('maps only candidates with available source locations', async () => {
    const stylesheet = await compileCssxStylesheet(
      [
        { id: '', candidates: { 'p-4': 'cssx-padding' } },
        { id: '/project/title.ts', candidates: { 'text-white': 'cssx-color' } },
      ],
      undefined,
      undefined,
      true,
      undefined,
      true,
      '/project',
    );

    expect(stylesheet.map?.sources).toEqual(['title.ts']);
    expect(stylesheet.map?.mappings).not.toBe('');
  });

  it('can compile a stylesheet without a CSS source map', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/project/button.ts', candidates: { 'p-4': 'cssx-padding' } }],
      undefined,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.cssx-padding');
    expect(stylesheet.map).toBeUndefined();
  });

  it('adds the Tailwind-compatible preflight by default before utility rules, including when no utilities are present', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/project/button.ts', candidates: { 'p-4': 'cssx-padding' } }],
      undefined,
      undefined,
      false,
      undefined,
    );

    expect(stylesheet.css).toContain('box-sizing:border-box');
    expect(stylesheet.css).toContain('font-family:ui-sans-serif,system-ui,sans-serif');
    expect(stylesheet.css).toContain('button,input,select,optgroup,textarea');
    expect(stylesheet.css.indexOf('box-sizing:border-box')).toBeLessThan(stylesheet.css.indexOf('.cssx-padding{'));
    const resetOnly = await compileCssxStylesheet([], undefined, undefined, false);
    expect(resetOnly.css).toContain('body{margin:0;line-height:inherit}');
    const layeredResetOnly = await compileCssxStylesheet([], undefined, 'cssx', false);
    expect(layeredResetOnly.css).toMatch(/^@layer cssx\{/);
  });

  it('allows applications with their own global baseline to opt out of preflight', async () => {
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/project/button.ts', candidates: { 'p-4': 'cssx-padding' } }],
      undefined,
      undefined,
      false,
      undefined,
      false,
    );

    expect(stylesheet.css).toContain('.cssx-padding');
    expect(stylesheet.css).not.toContain('box-sizing:border-box');
    expect(stylesheet.css).not.toContain('button,input,select,optgroup,textarea');
  });

  it('retains candidate source locations in final CSS mappings', async () => {
    const transformed = await transformRequired(
      "import * as cssx from '@cssxio/cssx';\nexport const styles = cssx.create({ root: 'p-4' });",
      '/project/located.ts',
    );
    expect(transformed.origins['p-4']).toEqual({ line: 1, column: 22 });

    const stylesheet = await compileCssxStylesheet([
      { id: '/project/located.ts', candidates: transformed.candidates, origins: transformed.origins },
    ]);
    expect(decodeFirstMapping(stylesheet.map?.mappings ?? '')).toEqual([expect.any(Number), 0, 1, 22]);
  });

  it('extracts static sx literals while retaining dynamic conditional class joining', async () => {
    const result = await transformRequired(
      `import { sx } from '@cssxio/cssx'; export const className = sx('p-4', disabled && 'opacity-50');`,
      '/project/inline.ts',
    );
    const css = serializeCss(result.rules);

    expect(result.code).toContain('sx("');
    expect(result.code).toContain('disabled && "');
    expect(css).toContain('padding:calc(0.25rem * 4)');
    expect(css).toContain('opacity:0.5');
  });

  it('extracts sx calls directly from Astro templates', async () => {
    const result = await transformRequired(
      `---\nimport { sx } from '@cssxio/cssx';\n---\n<main class={sx('p-4', disabled && 'opacity-50')} />`,
      '/project/page.astro',
    );
    const css = serializeCss(result.rules);

    expect(result.code).toContain('class={sx("');
    expect(result.code).toContain('disabled && "');
    expect(css).toContain('padding:calc(0.25rem * 4)');
    expect(css).toContain('opacity:0.5');
  });

  it('extracts CSSX calls from Vue SFC script setup and template bindings', async () => {
    const result = await transformRequired(
      `<script setup lang="ts">\nimport * as cssx from '@cssxio/cssx';\nimport { sx } from '@cssxio/cssx';\nconst styles = cssx.create({ title: 'text-3xl font-semibold' });\nconst title = cssx.props(styles.title);\nconst enabled = true;\n</script>\n<template><h1 :class="sx(title.className, 'text-3xl', enabled && 'text-blue-500')">CSSX</h1></template>`,
      '/project/App.vue',
    );
    const css = serializeCss(result.rules);

    expect(result.code).toContain('<script setup lang="ts">');
    expect(result.code).toContain('<template><h1 :class="sx(title.className, \'s');
    expect(result.code).not.toContain("'text-3xl'");
    expect(css).toContain('font-size:1.875rem');
    expect(css).toContain('line-height:calc(2.25 / 1.875)');
    expect(css).toContain('font-weight:600');
    expect(css).toContain('color:oklch(62.27% 0.214 259.815)');
    expect(result.origins['font-semibold']).toMatchObject({ line: 3 });
    expect(result.origins['text-blue-500']).toMatchObject({ line: 7 });
    const stylesheet = await compileCssxStylesheet(
      [{ id: '/project/App.vue', candidates: result.candidates, origins: result.origins }],
      undefined,
      undefined,
      true,
      undefined,
      true,
      '/project',
    );
    expect(stylesheet.map?.sources).toEqual(['App.vue']);
  });

  it('handles Vue SFC parser errors, script variants, empty templates, and quoted expressions', async () => {
    await expect(
      transformCssxModule(
        `<script setup>import { sx } from '@cssxio/cssx';</script><template><main>`,
        '/project/Broken.vue',
      ),
    ).rejects.toThrow('Element is missing end tag');

    const emptyTemplate = `<template><main data-sx="@cssxio/cssx">sx</main></template>`;
    await expect(transformCssxModule(emptyTemplate, '/project/Empty.vue')).resolves.toBeNull();

    const noTemplateSx = await transformRequired(
      `<script lang="js">import { sx } from '@cssxio/cssx'; export const style = sx('p-4');</script><template><main /></template>`,
      '/project/Script.vue',
    );
    expect(noTemplateSx.code).toContain('<script lang="js">');

    const quoted = await transformRequired(
      `<script>export const unused = true;</script><script setup lang="tsx">\nimport * as cssx from '@cssxio/cssx';\nimport { sx } from '@cssxio/cssx';\nconst styles = cssx.create({ root: 'p-4' });\nexport const root = cssx.props(styles.root);\n</script><template><main :class='sx("p-4")' /><span>{{ sx(label === 'it\\'s\\n' && 'text-lg') }}</span></template>`,
      '/project/Quoted.vue',
      { reusabilityBudget: 100 },
    );
    expect(quoted.code).toContain('<script setup lang="tsx">');
    expect(quoted.code).toContain('sx(');
    expect(quoted.atomicClasses.length).toBeGreaterThan(0);
    expect(serializeCss(quoted.rules)).toContain('font-size:1.125rem');

    const nestedAttribute = await transformRequired(
      `<script setup>\nimport { sx } from '@cssxio/cssx';\nconst kind = 'x';\nconst label = 'a\\nb';\n</script><template><main :class="kind === 'x' && sx(label === 'a\\nb' && 'p-4')" /></template>`,
      '/project/Nested.vue',
    );
    expect(nestedAttribute.code).toContain(`:class="kind === 'x' && sx(label === 'a\\nb' && '`);
  });

  it('skips Astro templates without sx calls and handles escaped strings in dynamic expressions', async () => {
    await expect(
      transformCssxModule("---\nimport { sx } from '@cssxio/cssx';\n---\n<main />", '/project/empty.astro'),
    ).resolves.toBeNull();

    const result = await transformRequired(
      "---\nimport { sx } from '@cssxio/cssx';\n---\n<main class={sx('p-4', value === 'it\\'s')} />",
      '/project/escaped.astro',
    );

    expect(result.code).toContain("value === 'it\\'s'");
    expect(serializeCss(result.rules)).toContain('padding:calc(0.25rem * 4)');
  });

  it('folds static props without a runtime import and emits only its hashed rules', async () => {
    const result = await transformRequired(
      `import * as cssx from '@cssxio/cssx'; const styles = cssx.create({ root: 'p-5 bg-red-500' }); export const rootProps = cssx.props(styles.root);`,
      '/project/static.ts',
    );
    const css = serializeCss(result.rules);
    const classNames = [...result.code.matchAll(/\"?className\"?\s*:\s*\"([^\"]+)\"/g)].flatMap(
      (match) => match[1]?.split(' ') ?? [],
    );

    expect(result.code).not.toMatch(/from\s+['"]@cssxio\/cssx['"]/);
    expect(result.rules).toHaveLength(1);
    expect(classNames.length).toBeGreaterThan(0);
    expect(classNames.every((className) => css.includes(`.${className}`))).toBe(true);
    expect(result.atomicClasses.every((className) => css.includes(`.${className}`))).toBe(true);
    expect(result.candidates).toHaveProperty('p-5');
    expect(css).not.toContain('p-5');
    expect(css).not.toContain('bg-red-500');
  });

  it('extracts variant and arbitrary-property candidates through the CSSX compiler', async () => {
    const result = await transformRequired(
      `import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'sm:hover:bg-red-500 [mask-type:luminance]' });`,
      '/project/variants.ts',
    );
    const css = serializeCss(result.rules);

    expect(css).toContain('mask-type:luminance');
    expect(css).toContain('@media (width >= 40rem)');
    expect(css).toContain('@media (hover: hover)');
    expect(css).not.toContain('sm\\:hover\\:bg-red-500');
  });

  it('keeps hashes and CSS ordering stable across repeated and reordered module transforms', async () => {
    const modules = [
      [
        `import * as cssx from '@cssxio/cssx'; export const first = cssx.create({ root: 'p-5 hover:bg-red-500' });`,
        '/project/first.ts',
      ],
      [
        `import * as cssx from '@cssxio/cssx'; export const second = cssx.create({ root: 'text-white gap-2' });`,
        '/project/second.ts',
      ],
    ] as const;
    const forward = await Promise.all(modules.map(([code, id]) => transformRequired(code, id)));
    const reverse = await Promise.all([...modules].reverse().map(([code, id]) => transformRequired(code, id)));
    const repeat = await Promise.all(modules.map(([code, id]) => transformRequired(code, id)));

    expect(serializeCss(forward.flatMap((result) => result.rules))).toBe(
      serializeCss(reverse.flatMap((result) => result.rules)),
    );
    expect(serializeCss(forward.flatMap((result) => result.rules))).toBe(
      serializeCss(repeat.flatMap((result) => result.rules)),
    );
  });

  it('emits Vite and Rollup CSS from the final module graph, including cached metadata', async () => {
    const plugin = pluginFor('vite');
    const transformed = await plugin.transform.handler(source, '/project/styles.ts');
    const additional = await plugin.transform.handler(
      `import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'text-white' });`,
      '/project/additional.ts',
    );
    const emitted: any[] = [];
    const context = {
      emitFile(asset: unknown) {
        emitted.push(asset);
      },
      getModuleInfo(id: string) {
        if (id === '/project/styles.ts') {
          return { meta: transformed.meta };
        }
        if (id === '/project/additional.ts') {
          return { meta: additional.meta };
        }
        return null;
      },
    };
    const bundle = {
      'entry.js': { type: 'chunk', modules: { '/project/styles.ts': {}, '/project/additional.ts': {} } },
    };

    await plugin.rollup.generateBundle.call(context, {}, bundle);
    await plugin.rollup.generateBundle.call(context, {}, bundle);

    expect(emitted).toHaveLength(4);
    expect(emitted[0]).toMatchObject({ type: 'asset', fileName: 'cssx.css' });
    expect(emitted[0].source).toContain('padding:calc(0.25rem * 5)');
    expect(emitted[0].source.match(/padding:calc\(0\.25rem \* 5\)/g)).toHaveLength(1);
    expect(emitted[0].source).not.toContain(':root');
    expect(emitted[1]).toMatchObject({ type: 'asset', fileName: 'cssx.css.map' });
    expect(JSON.parse(emitted[1].source).sources).toEqual(['<external>/additional.ts', '<external>/styles.ts']);
  });

  it('retains transformed CSSX candidates when Vite does not retain plugin metadata', async () => {
    const plugin = pluginFor('vite');
    await plugin.transform.handler(source, '/project/styles.ts?astro&type=script');
    const emitted: any[] = [];

    await plugin.vite.generateBundle.call(
      {
        emitFile(asset: unknown) {
          emitted.push(asset);
        },
        getModuleInfo() {
          return { meta: {} };
        },
      },
      {},
      { 'entry.js': { type: 'chunk', modules: {} } },
    );

    expect(emitted).toHaveLength(2);
    expect(emitted[0].source).toContain('padding:calc(0.25rem * 5)');
    expect(emitted[1]).toMatchObject({ fileName: 'cssx.css.map' });
  });

  it('removes Vite candidates when a watched source file is deleted', async () => {
    const plugin = pluginFor('vite');
    await plugin.transform.handler(source, '/project/styles.ts');
    plugin.watchChange('/project/styles.ts', { event: 'delete' });
    const emitted: unknown[] = [];

    await plugin.vite.generateBundle.call(
      {
        emitFile(asset: unknown) {
          emitted.push(asset);
        },
        getModuleInfo() {
          return null;
        },
      },
      {},
      { 'entry.js': { type: 'chunk', modules: {} } },
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({ fileName: 'cssx.css' });
    expect(String((emitted[0] as { source: unknown }).source)).toContain('box-sizing:border-box');
  });

  it('serves a virtual Vite stylesheet and refreshes it after module transforms', async () => {
    const plugin = pluginFor('vite');
    let middleware: ((request: any, response: any, next: () => void) => void) | undefined;
    const messages: any[] = [];
    await plugin.vite.configureServer({
      config: { base: '/' },
      middlewares: {
        use(handler: typeof middleware) {
          middleware = handler;
        },
      },
      ws: {
        send(message: unknown) {
          messages.push(message);
        },
      },
    });

    await plugin.transform.handler(source, '/project/styles.ts');
    const response: { headers: Record<string, string>; body?: string } = { headers: {} };
    await new Promise<void>((resolvePromise) =>
      middleware?.(
        { url: '/cssx.css?direct' },
        {
          setHeader(name: string, value: string) {
            response.headers[name] = value;
          },
          end(body?: string) {
            response.body = body;
            resolvePromise();
          },
        },
        resolvePromise,
      ),
    );

    expect(response.headers['Content-Type']).toContain('text/css');
    expect(response.headers['Cache-Control']).toBe('no-store');
    expect(response.body).toContain('padding:calc(0.25rem * 5)');
    expect(messages).toEqual([]);
  });

  it('uses stable development selectors in Vite dev-server mode', async () => {
    const plugin = pluginFor('vite');
    await plugin.vite.configureServer({
      config: { base: '/' },
      middlewares: { use() {} },
      ws: { send() {} },
    });

    const transformed = await plugin.transform.handler(
      `import * as cssx from '@cssxio/cssx'; const styles = cssx.create({ root: 'p-4' }); export const props = cssx.props(styles.root);`,
      '/project/styles.ts',
    );

    expect(transformed.code).toMatch(/className: "d[a-z0-9]+"/);
    expect(transformed.code).not.toMatch(/className: "s[0-9A-Za-z]+x"/);
  });

  it('applies allocator options through the Webpack adapter', async () => {
    const plugin = pluginFor('webpack', { className: { prefix: 'web-', suffix: '-css' } });
    const transformed = await plugin.transform.handler(
      `import { sx } from '@cssxio/cssx'; export const className = sx('p-4');`,
      '/project/styles.ts',
    );

    expect(transformed.code).toMatch(/"web-[0-9A-Za-z]+-css"/);
  });
});
