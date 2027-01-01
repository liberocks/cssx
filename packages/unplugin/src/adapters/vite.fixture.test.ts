import { svelte } from '@sveltejs/vite-plugin-svelte';
import vue from '@vitejs/plugin-vue';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer } from 'vite';
import { describe, expect, it, vi } from 'vitest';

import cssxSvelteKit from '../sveltekit';
import { sealCompactClassNameManifest } from '../transforms/compact-class-names';
import cssxVite from './vite';

const require = createRequire(import.meta.url);
const cssxSource = fileURLToPath(new URL('../../../cssx/src/index.ts', import.meta.url));

/** Reads a CSSX virtual Vite asset without opening a network socket. */
async function readViteAsset(server: { readonly middlewares: unknown }, url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const headers = new Map<string, string>();
    const middlewares = server.middlewares as (
      request: { url: string; headers: Record<string, string>; method: string },
      response: {
        statusCode: number;
        setHeader(name: string, value: string): void;
        getHeader(name: string): string | undefined;
        hasHeader(name: string): boolean;
        removeHeader(name: string): void;
        writeHead(status: number): void;
        end(body?: string): void;
      },
      next: (error?: unknown) => void,
    ) => void;
    middlewares(
      { url, headers: {}, method: 'GET' },
      {
        statusCode: 200,
        setHeader(name, value) {
          headers.set(name.toLowerCase(), value);
        },
        getHeader(name) {
          return headers.get(name.toLowerCase());
        },
        hasHeader(name) {
          return headers.has(name.toLowerCase());
        },
        removeHeader(name) {
          headers.delete(name.toLowerCase());
        },
        writeHead(status) {
          this.statusCode = status;
        },
        end(body = '') {
          resolve(body);
        },
      },
      (error) => reject(error ?? new Error(`No Vite middleware served ${url}.`)),
    );
  });
}

describe('CSSX Vite fixture', () => {
  it('keeps CSSX transforms while omitting Vite HTML rewriting for SvelteKit', () => {
    const plugin = cssxSvelteKit({ mode: 'production' });

    expect(Array.isArray(plugin)).toBe(false);
    expect(plugin.transform).toBeDefined();
    expect(plugin.transformIndexHtml).toBeUndefined();
  });

  it('extracts all CSSX APIs from a Svelte component in bundled and chunk CSS modes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-svelte-'));
    try {
      await Promise.all([mkdir(join(root, 'src')), mkdir(join(root, 'node_modules'))]);
      await symlink(
        require.resolve('svelte/package.json').replace(/\/package\.json$/, ''),
        join(root, 'node_modules/svelte'),
      );
      await writeFile(
        join(root, 'src/App.svelte'),
        `<script>
import * as cssx from '@cssxio/cssx';
import { sx } from '@cssxio/cssx';
const styles = cssx.create({ button: 'rounded px-4 py-2' });
const button = cssx.variants({
  variants: { active: { true: 'bg-blue-600 text-white', false: 'bg-gray-100 text-slate-900' } },
});
let active = false;
</script>
<button class={cssx.props(styles.button, button({ active })).className} onclick={() => active = !active}>
  <span class={sx('text-sm', active && 'font-semibold')}>CSSX Svelte</span>
</button>`,
      );
      await writeFile(
        join(root, 'src/main.js'),
        "import { mount } from 'svelte'; import App from './App.svelte'; mount(App, { target: document.getElementById('app') });",
      );
      await writeFile(
        join(root, 'index.html'),
        '<div id="app"></div><script type="module" src="/src/main.js"></script>',
      );

      const common = {
        root,
        logLevel: 'silent' as const,
        resolve: { alias: { '@cssxio/cssx': cssxSource } },
        build: { emptyOutDir: true },
      };
      await build({
        ...common,
        plugins: [cssxVite({ cssFileName: 'assets/cssx.css', sourceMap: false }), svelte()],
        build: { ...common.build, outDir: 'dist-bundle' },
      });

      const bundledCss = await readFile(join(root, 'dist-bundle/assets/cssx.css'), 'utf8');
      expect(bundledCss).toContain('padding-left:calc(0.25rem * 4)');
      expect(bundledCss).toContain('background-color:');
      expect(bundledCss).toContain('font-weight:600');

      await build({
        ...common,
        plugins: [cssxVite({ cssExtraction: 'chunks', sourceMap: false }), svelte()],
        build: { ...common.build, outDir: 'dist-chunks' },
      });

      const chunkManifest = JSON.parse(await readFile(join(root, 'dist-chunks/cssx-chunks.json'), 'utf8')) as {
        readonly modules: Readonly<Record<string, string>>;
        readonly chunks: Readonly<Record<string, { readonly css: readonly string[] }>>;
      };
      expect(Object.keys(chunkManifest.modules)).toContain('src/App.svelte');
      expect(Object.values(chunkManifest.chunks).some((chunk) => chunk.css.length > 0)).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('builds a prerendered SvelteKit route with server-rendered CSSX markup and CSS assets', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'cssx-sveltekit-')));
    try {
      await Promise.all([
        mkdir(join(root, 'src/routes'), { recursive: true }),
        mkdir(join(root, 'node_modules/@sveltejs'), { recursive: true }),
        mkdir(join(root, 'node_modules')),
      ]);
      await Promise.all([
        symlink(
          require.resolve('svelte/package.json').replace(/\/package\.json$/, ''),
          join(root, 'node_modules/svelte'),
        ),
        symlink(
          require.resolve('@sveltejs/kit/package.json').replace(/\/package\.json$/, ''),
          join(root, 'node_modules/@sveltejs/kit'),
        ),
      ]);
      await writeFile(
        join(root, 'package.json'),
        JSON.stringify({ name: 'cssx-sveltekit-fixture', private: true, type: 'module' }),
      );
      const vitePluginPath = fileURLToPath(new URL('../sveltekit.ts', import.meta.url));
      const viteCliPath = join(dirname(require.resolve('vite/package.json')), 'bin/vite.js');
      await writeFile(
        join(root, 'vite.config.js'),
        `import cssxSvelteKit from ${JSON.stringify(vitePluginPath)};
import { sveltekit } from '@sveltejs/kit/vite';

const adapter = {
  name: 'cssx-test-adapter',
  async adapt(builder) {
    builder.writeClient('build/client');
    builder.writePrerendered('build/prerendered');
    builder.writeServer('build/server');
  },
};

const cssx = cssxSvelteKit({ cssFileName: 'assets/cssx.css', sourceMap: false });

export default {
  plugins: [cssx, ...(await sveltekit({ adapter, prerender: { entries: ['*'] } }))],
  resolve: { alias: { '@cssxio/cssx': ${JSON.stringify(cssxSource)} } },
};`,
      );
      await writeFile(
        join(root, 'src/app.html'),
        '<!doctype html><html><head>%sveltekit.head%</head><body><div>%sveltekit.body%</div></body></html>',
      );
      await writeFile(join(root, 'src/routes/+page.js'), 'export const prerender = true;');
      await writeFile(
        join(root, 'src/routes/+page.svelte'),
        `<script>
import { sx } from '@cssxio/cssx';
let count = 0;
</script>
<svelte:head><title>CSSX SvelteKit</title></svelte:head>
<main class={sx('min-h-screen p-8')}>
  <h1 class={sx('text-3xl font-semibold')}>CSSX SvelteKit</h1>
  <button class={sx('rounded px-4 py-2')} onclick={() => count += 1}>Count {count}</button>
</main>`,
      );

      const buildResult = spawnSync(process.execPath, [viteCliPath, 'build'], {
        cwd: root,
        encoding: 'utf8',
      });
      expect(buildResult.status, `${buildResult.stdout}\n${buildResult.stderr}`).toBe(0);

      const prerendered = await readFile(join(root, 'build/prerendered/index.html'), 'utf8');
      const css = await readFile(join(root, 'build/client/assets/cssx.css'), 'utf8');
      expect(prerendered).toContain('<title>CSSX SvelteKit</title>');
      expect(prerendered).toContain('CSSX SvelteKit');
      expect(prerendered).toMatch(/class="s[^"]+"/);
      expect(css).toContain('min-height:100vh');
      expect(css).toContain('font-weight:600');
      expect(css).toContain('padding-left:calc(0.25rem * 4)');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it('extracts CSSX calls from Vue SFC script setup and template bindings', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-vue-'));
    try {
      await mkdir(join(root, 'src'));
      await writeFile(
        join(root, 'src/App.vue'),
        `<script setup lang="ts">
import * as cssx from '@cssxio/cssx';
import { sx } from '@cssxio/cssx';
const styles = cssx.create({ title: 'text-3xl font-semibold' });
const title = cssx.props(styles.title);
const active = true;
const kind = 'x';
</script>
<template><main :class="kind === 'x' && sx(title.className, 'p-4', active && 'text-blue-500')">CSSX</main></template>`,
      );
      await writeFile(
        join(root, 'src/main.ts'),
        "import { createApp } from 'vue'; import App from './App.vue'; createApp(App).mount('#app');",
      );
      await writeFile(
        join(root, 'index.html'),
        '<div id="app"></div><script type="module" src="/src/main.ts"></script>',
      );

      await build({
        root,
        logLevel: 'silent',
        plugins: [cssxVite({ cssFileName: 'assets/cssx.css', sourceMap: false }), vue()],
        resolve: { alias: { vue: require.resolve('vue'), '@cssxio/cssx': cssxSource } },
        build: { emptyOutDir: true, outDir: 'dist' },
      });

      const css = await readFile(join(root, 'dist/assets/cssx.css'), 'utf8');
      expect(css).toContain('font-size:1.875rem');
      expect(css).toContain('font-weight:600');
      expect(css).toContain('padding:calc(0.25rem * 4)');
      expect(css).toContain('color:oklch(62.27% 0.214 259.815)');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('emits CSS from a real Vite production library build', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-'));
    try {
      await mkdir(join(root, 'src'));
      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-5 hover:bg-red-500' });",
      );

      await build({
        root,
        logLevel: 'silent',
        plugins: [cssxVite({ cssFileName: 'assets/cssx.css', sourceMap: false })],
        build: {
          emptyOutDir: true,
          lib: { entry: join(root, 'src/main.ts'), formats: ['es'], fileName: 'main' },
          outDir: 'dist',
        },
      });

      const css = await readFile(join(root, 'dist/assets/cssx.css'), 'utf8');
      expect(css).toContain('padding:calc(0.25rem * 5)');
      expect(css).toContain('@media (hover: hover)');
      expect(css).not.toContain('sourceMappingURL');
      await expect(readFile(join(root, 'dist/assets/cssx.css.map'), 'utf8')).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('emits matching configured-length class names from one sealed build map', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-compact-'));
    const manifestPath = join(root, 'classnames.json');
    try {
      await mkdir(join(root, 'src'));
      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-5 hover:bg-red-500' });",
      );
      vi.stubEnv('CSSX_CLASS_NAME_MAP', manifestPath);
      vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'discover');
      vi.stubEnv('CSSX_BUILD_ID', 'compact-vite-test');

      const options = {
        root,
        logLevel: 'silent' as const,
        plugins: [cssxVite({ compactClassNameLength: 2, cssFileName: 'assets/cssx.css', sourceMap: false })],
        build: {
          emptyOutDir: true,
          lib: { entry: join(root, 'src/main.ts'), formats: ['es' as const], fileName: 'main' },
          outDir: 'dist',
        },
      };
      await build(options);
      await sealCompactClassNameManifest(manifestPath);
      vi.stubEnv('CSSX_CLASS_NAME_PHASE', 'emit');
      await build(options);

      const css = await readFile(join(root, 'dist/assets/cssx.css'), 'utf8');
      const javascriptFile = (await readdir(join(root, 'dist'))).find((fileName) => /\.m?js$/.test(fileName));
      if (!javascriptFile) {
        throw new Error('Vite did not emit a JavaScript library asset.');
      }
      const javascript = await readFile(join(root, 'dist', javascriptFile), 'utf8');
      const names = Object.values(JSON.parse(await readFile(manifestPath, 'utf8')).names) as string[];
      expect(JSON.parse(await readFile(manifestPath, 'utf8')).length).toBe(2);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names).size).toBe(names.length);
      expect(names.every((name) => /^[A-Za-z_][A-Za-z0-9_-]$/.test(name))).toBe(true);
      expect(names.some((name) => javascript.includes(name))).toBe(true);
      expect(names.some((name) => css.includes(`.${name}`))).toBe(true);
      for (const name of names) {
        expect(`${javascript}${css}`).toContain(name);
      }
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serves virtual CSS and injects the development HMR listener through Vite', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cssx-vite-dev-'));
    const server = await createServer({
      root,
      logLevel: 'silent',
      plugins: [cssxVite({ theme: '@theme reference { --color-brand: #123456; }', sourceMap: true })],
    });
    try {
      await mkdir(join(root, 'src'));
      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'p-5 bg-brand' });",
      );
      const initial = await server.environments.client.transformRequest('/src/main.ts');
      const css = await readViteAsset(server, '/cssx.css');

      expect(css).toContain('padding:calc(var(--spacing) * 5)');
      expect(css).toContain('background-color:var(--color-brand)');
      const map = JSON.parse(await readViteAsset(server, '/cssx.css.map')) as { sources: string[] };
      expect(map.sources).toContain('src/main.ts');

      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'bg-red-500' });",
      );
      const active = await server.environments.client.moduleGraph.getModuleByUrl('/src/main.ts');
      if (!active?.file) {
        throw new Error('Vite did not retain the transformed source module.');
      }
      server.watcher.emit('change', active.file);
      server.environments.client.moduleGraph.onFileChange(active.file);
      const transformed = await server.environments.client.transformRequest('/src/main.ts');
      expect(transformed?.code).not.toBe(initial?.code);
      const updated = await readViteAsset(server, '/cssx.css');
      expect(updated).toContain('background-color:var(--color-red-500)');

      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'not-a-utility' });",
      );
      server.watcher.emit('change', active.file);
      server.environments.client.moduleGraph.onFileChange(active.file);
      await expect(server.environments.client.transformRequest('/src/main.ts')).rejects.toThrow('cannot');

      await writeFile(
        join(root, 'src/main.ts'),
        "import * as cssx from '@cssxio/cssx'; export const styles = cssx.create({ root: 'text-white' });",
      );
      server.watcher.emit('change', active.file);
      server.environments.client.moduleGraph.onFileChange(active.file);
      await server.environments.client.transformRequest('/src/main.ts');
      const recovered = await readViteAsset(server, '/cssx.css');
      expect(recovered).toContain('color:var(--color-white)');

      await rm(join(root, 'src/main.ts'));
      server.watcher.emit('unlink', active.file);
      server.environments.client.moduleGraph.onFileDelete(active.file);
      const deleted = await readViteAsset(server, '/cssx.css');
      expect(deleted).toContain('box-sizing:border-box');
    } finally {
      await server.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
