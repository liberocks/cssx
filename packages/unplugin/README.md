# @cssxio/unplugin

CSSX has build tool adapters at these entrypoints:

```ts
import cssxEsbuild from '@cssxio/unplugin/esbuild';
import cssxRollup from '@cssxio/unplugin/rollup';
import cssxRspack from '@cssxio/unplugin/rspack';
import cssxVite from '@cssxio/unplugin/vite';
import cssxWebpack from '@cssxio/unplugin/webpack';
```

Each adapter entrypoint and the package root exports the shared
`CssxPluginOptions` interface for typed configuration:

```ts
import cssx from '@cssxio/unplugin/vite';
import type { CssxPluginOptions } from '@cssxio/unplugin/vite';

const cssxOptions: CssxPluginOptions = {
  cssFileName: 'static/cssx.css',
  darkMode: 'class',
  naming: 'hash',
  className: { length: 2 },
  sourceMap: false,
};

export default { plugins: [cssx(cssxOptions)] };
```

For Next.js, use the supported integration. It prepares one complete stylesheet, coordinates compiler workers, handles App Router inclusion and development updates, and sends CSS through Next's normal stylesheet pipeline. The browser bridge checks the stylesheet identity already included in the page, avoiding a redundant initial replacement even when transformed JavaScript is stale; later CSS-only edits are applied atomically without waiting for JavaScript HMR.

The integration requires `app/layout.js`, `app/layout.jsx`, `app/layout.ts`, `app/layout.tsx`, or the equivalent under `src/app`. It reports a configuration error for projects without an App Router root layout.

```js
// next.config.mjs
import { withCSSX } from '@cssxio/unplugin/next';

export default withCSSX(
  {},
  {
    theme: '@theme reference { --color-brand: #171717; }',
    debug: true,
  },
);
```

CSSX defaults to serial `s…x` names and a persisted `.cssx/classnames.json` manifest in production `withCSSX` builds. Development uses source-addressed composite names based on module identity and CSSX call order, so changing literal text or its length leaves existing selectors stable. Development skips class-name compression, manifest writes, and reusable-fragment planning and caches project metadata so an existing source file is transformed again only when it changes. Next.js 16 projects can select either bundler with `next dev --webpack` / `next build --webpack`, or `next dev --turbopack` / `next build --turbopack`. MDX source files are compiled by the helper; install `@mdx-js/mdx` when a project contains `.md` or `.mdx` files. Configure serializable remark, rehype, or recma plugins with `mdx`. Use `sourceRoots` for linked workspace packages outside the project root.

For randomized generated classes, run production commands through `cssx-build`.
The wrapper executes the command once to discover CSSX classes, seals one
collision-checked map, then executes it again to emit the final assets. Set
`compactClassNameLength` on each adapter to choose a length from 2 through 32;
it defaults to 3. The first character is a letter or underscore, and each
remaining character is a letter, digit, hyphen, or underscore. Caller-owned
classes and classes in precompiled package styles keep their names. Use the same
length for every process sharing a build session. If resuming an older build
session, remove its session directory and rerun discovery.

```ts
import cssx from '@cssxio/unplugin/vite';

cssx({ compactClassNameLength: 4 });
```

```sh
pnpm exec cssx-build run -- pnpm build
```

Nested `cssx-build run` commands reuse the active map and build phase. This
supports build orchestrators that invoke a package's wrapped production build
without creating a second session or removing the map owned by the outer build.

For client, server, or prerender jobs run by separate CI processes, use the
same session directory and build ID for discovery. Wait for all discovery jobs
before sealing the map, then emit each target with that sealed session:

```sh
pnpm exec cssx-build discover --session node_modules/.cache/cssx/release -- pnpm build:client
pnpm exec cssx-build discover --session node_modules/.cache/cssx/release -- pnpm build:server
pnpm exec cssx-build seal --session node_modules/.cache/cssx/release
pnpm exec cssx-build emit --session node_modules/.cache/cssx/release -- pnpm build:client
pnpm exec cssx-build emit --session node_modules/.cache/cssx/release -- pnpm build:server
```

The wrapper works with Vite, Rollup, Webpack, Rspack, esbuild, and Next.js
production integrations. It adds a full production pass, so builds that use
`run` take about twice as long as one build. The mapping uses a fresh random
assignment per session and prevents collisions within that session. Separate
deployments can still reuse a class by chance, so serve matching HTML,
JavaScript, and CSS as one deployment.

Development project scans also use a persistent cache by default at
`<project>/node_modules/.cache/cssx/project-scan`. Set `persistentCache: false`
to disable disk persistence while keeping the in-process HMR cache, or set
`cacheDirectory` to use another relative or absolute directory. To clear the
cache, stop the development server and remove that directory. Cache format
version 1 stores only CSSX source metadata and the built-in class-name allocator
snapshot; generated CSS and transformed JavaScript are always rebuilt. Each
module record is addressed by its project-relative path and SHA-256 source
digest. The project fingerprint includes CSSX compiler ABI and installed
version, plugin options, theme file contents, configured MDX extension entry
contents, and the Node/native target. Added, renamed, deleted, edited, or
unsupported dynamic source files are reconciled from the current project tree.
Theme, configuration, extension, compiler, or target changes invalidate the
affected project snapshot. Cache files are checksummed and atomically replaced;
missing, corrupt, oversized, or incompatible files trigger a safe rebuild.

The scanner has no cross-module transform dependency edges: static metadata is
derived from one file and the shared compiler configuration. Imported runtime
values and dynamic `import()` results are not folded into CSSX metadata, so
those calls stay on the runtime fallback path. Editing a source file therefore
retransforms that file without retransformation of unrelated files; changing a
shared theme or compiler configuration invalidates all affected source records.

`withCSSX` detects Next.js development versus production mode. Other adapters infer development from `NODE_ENV=development`, an active Vite server, a development compiler mode, or Rollup watch mode. esbuild has no standard mode signal, so set `mode: 'development'` explicitly. `mode: 'production'` disables development behavior.

Production builds append a fresh build scope to CSSX-generated class names, including when `naming`, `className`, or `stableClassNames` is explicitly configured. By default CSSX creates one random identifier per Node.js process and shares it with CSSX's Babel and bundler plugins. Set `buildId` in adapter options or `CSSX_BUILD_ID` in the environment when server, browser, or prerender output is produced by separate processes. Those jobs must use the same identifier and naming configuration. Use a new identifier for each deployment. The identifier accepts 1 through 64 letters, digits, underscores, or hyphens.

The build scope protects new CSSX markup from matching an atom or composite selector left over from an earlier build. It does not scope precompiled selectors included through `packageStyles`; those packages need their own versioned or content-addressed CSS delivery when class names can be reused. When browsers or CDNs cache the stylesheet itself, use a content-addressed output such as `cssFileName: 'assets/cssx-[hash].css'` and make the host serve the stylesheet path emitted by that build. CSSX does not choose deployment asset retention or rewrite application HTML.

`withCSSX` composes with a synchronous `webpack(config)` callback. It throws a clear error if an existing callback returns a Promise, since Next.js invokes that hook synchronously.

### Naming and compiler coordination

The legacy `stableClassNames: true` option selects source-addressed composite names (`d…`) and overrides the expected serial composite output. This behavior is unchanged for compatibility. New configurations can choose `naming: 'serial' | 'hash' | 'source'` separately from `coordination: 'memory' | 'manifest'`. `className` controls serial or hash atomic names and prefixes; `naming: 'source'` selects source-addressed composites while atomic names continue to use `className`.

Manifest coordination stores identity assignments and the serial counter under a lock, then replaces the JSON file atomically. Keep the manifest between builds to retain serial assignments. A fresh manifest can assign different serial values. A custom `classNameAllocator` is in-process only and cannot be combined with manifest coordination or `withCSSX`.

The persisted allocator format is versioned. Current version 2 snapshots record the compiler ABI as well as normalized naming options, assignments, reservations and the serial counter. A valid version 1 snapshot is accepted and upgraded to version 2 after the next successful transform, preserving its existing assignments. Unknown versions, malformed entries, changed naming options and a version 2 snapshot from another compiler ABI fail before transformation; they are never silently reset. To deliberately reset a manifest, remove it before rebuilding all server and client artifacts that use it.

Manifest assignments retain their allocator names. CSSX adds the production build scope to the emitted selectors and matching JavaScript for each build.

For independently produced server and client builds, use the same `buildId` or `CSSX_BUILD_ID`, CSSX compiler version, theme, naming options and source styles. Serial naming also requires `coordination: 'manifest'` with a shared `manifestPath`, because serial assignments depend on module traversal order. Hash identities use the compiler ABI, resolved theme, utility scope and emitted declarations; they do not include the working directory or module traversal order. The normal full hash length is the deterministic default. Configuring a shorter `className.length` can create collisions; CSSX probes another unique fragment, and the chosen fallback for a collision can depend on which colliding identity is allocated first. Keep the default length when builds must be independent of traversal order.

`cssFileName: 'assets/cssx-[hash].css'` names the output from the generated CSS contents. During a rolling deployment, keep the old hashed CSS asset available for as long as cached or already-open HTML can reference it. Old SSR/SSG markup is expected to load the stylesheet generated with that markup; it is not expected to work with an arbitrary stylesheet from a newer build. CSSX emits the assets but does not manage CDN or deployment retention.

### Vite route and chunk CSS

Vite builds can opt into CSS attached to the JavaScript chunks that use it:

```ts
import cssx from '@cssxio/unplugin/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [cssx({ cssExtraction: 'chunks' })],
  build: { cssCodeSplit: true },
});
```

`cssExtraction` defaults to `'bundle'`, which keeps the existing single CSSX stylesheet behavior. `'chunks'` is Vite-only, requires `build.cssCodeSplit: true`, and attaches each transformed module's CSSX rules to Vite's CSS module graph. Vite then emits shared and route-specific CSS assets and loads CSS for dynamic imports before the import resolves. The shared CSSX asset contains preflight and explicitly configured `packageStyles`; transformed module CSS remains associated with the owning chunk. Global CSS imported by the application continues through Vite's normal CSS pipeline. `cssFileName` controls the single CSSX output in `'bundle'` mode. Vite controls chunk stylesheet names in `'chunks'` mode.

Chunk builds also emit `cssx-chunks.json` at the Vite output root. The current schema has `formatVersion: 1`, a `chunks` map keyed by output JavaScript filename, and a `modules` map from project-relative source module IDs to output chunk filenames. Each chunk records its ordered `css` filenames, static `imports`, and `dynamicImports`. Virtual modules and modules outside the project root are omitted. Keep the format version check explicit when consuming this build artifact.

An SSR or prerender adapter can map the source modules rendered for a route to its initial stylesheet links and static JS preloads:

```ts
import {
  collectCssxChunkPreloads,
  collectCssxChunkStylesheets,
  type CssxViteChunkManifest,
} from '@cssxio/unplugin/vite';

const chunks = JSON.parse(manifestText) as CssxViteChunkManifest;
if (chunks.formatVersion !== 1) throw new Error('Unsupported CSSX chunk manifest.');

const routeModules = ['src/routes/account.tsx', 'src/components/SiteHeader.tsx'];
const stylesheets = collectCssxChunkStylesheets(chunks, routeModules);
const modulePreloads = collectCssxChunkPreloads(chunks, routeModules);
```

Emit one `<link rel="stylesheet">` for each returned CSS filename before sending rendered HTML. Resolve each filename against Vite's configured asset base, escape the URL for an HTML attribute, and preserve the returned order. Static imports are traversed dependency-first and duplicates are removed. Dynamic imports are intentionally not traversed: Vite attaches their CSS to the lazy chunk and loads it when that import is requested. Add application-wide CSS links from the Vite HTML entry before these route links, and let Vite's client entry load its own JavaScript normally. A route adapter should pass the source IDs for the modules it actually rendered; loading every module mapping would lose the initial CSS savings.

Treat both `cssx-chunks.json` and the associated hashed CSS and JavaScript outputs as one versioned deployment artifact. Publish all referenced assets before switching HTML traffic, and retain old assets for as long as cached documents, open tabs, service workers, or rollback builds can reference them. The manifest helps deployment adapters find assets; it does not upload them, rewrite HTML, purge a CDN, or manage retention. Critical CSS inlining remains a separate measured optimization.

For Webpack and Rspack, `className` configures CSSX's built-in allocator, which sibling compiler instances share when they have the same project root and plugin options. A custom `classNameAllocator` replaces that built-in allocator and must be supplied without `className`; it controls allocation only within the current process. Use manifest coordination when compiler processes must share serial assignments.

`debug: true` prints the effective naming mode, selector coverage, and compiler mapping status. `debug: { reportFile: 'path/to/report.json' }` writes an opt-in JSON report, schema version 2, with utilities, source locations, generated classes, selector checks, manifest coordination status, and inspector metadata (`inspector.version: 1`). Inspector fragments list all known source contributors and compiler-resolved declarations. For recorded static compositions, conflict entries explain the earlier utility group cleared by the later utility and identify its winning declaration. This follows CSSX's supported composition rules; it does not model arbitrary browser cascade, external stylesheets, or runtime-generated class values. `lookupCssxDebugFragment(report, className)` performs a read-only lookup in an in-memory report. `serverClientMappings.status` is `manifest-shared` when a manifest is configured and collected modules agree, `mismatch` when one utility maps to different classes, or `consistent-in-process` when collected modules agree under an in-process allocator. Debug reports are not written unless `debug.reportFile` is explicitly configured. Absolute source paths are normalized to project-relative IDs; outside-root and virtual sources use opaque labels, and source contents are never embedded.

Add the selected generic adapter to your build tool `plugins` setting:

```ts
// vite.config.ts
import cssx from '@cssxio/unplugin/vite';

export default { plugins: [cssx()] };
```

### Vue 3 with Vite

Place CSSX before Vue in the Vite plugin list. CSSX transforms `create` and
`sx` calls in `<script>`, `<script setup>`, and `:class="sx(...)"` template
bindings. Static plain `class="..."` attributes are intentionally left alone.

```ts
import cssx from '@cssxio/unplugin/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [cssx(), vue()] });
```

### Svelte 5 with Vite

Place CSSX before the Svelte plugin. CSSX transforms `create`, `props`,
`variants`, and imported `sx()` calls in Svelte scripts and template
expressions such as `class={sx('rounded px-4')}`. Ordinary static class
attributes remain caller-owned and pass through unchanged. The Svelte compiler
is an optional peer dependency; install Svelte and
`@sveltejs/vite-plugin-svelte` in the host application.

```ts
import cssx from '@cssxio/unplugin/vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [cssx(), svelte()] });
```

### SvelteKit

Use the SvelteKit entrypoint alongside `sveltekit()` from `@sveltejs/kit/vite`.
SvelteKit renders application HTML through its SSR pipeline and does not
support Vite's `transformIndexHtml` hook. This entrypoint omits CSSX's
HTML-based development HMR client while retaining CSSX transforms and
stylesheet extraction.

```ts
import cssx from '@cssxio/unplugin/sveltekit';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig(async () => ({
  plugins: [cssx(), ...(await sveltekit())],
}));
```

The default bundled stylesheet is the simplest SvelteKit setup. Vite chunk CSS
is also available, but SSR or prerender adapters must use `cssx-chunks.json`
and the route helpers documented above to emit the appropriate stylesheet
links. CSSX does not rewrite SvelteKit's rendered HTML.

```js
// rollup.config.js
import cssx from '@cssxio/unplugin/rollup';

export default { plugins: [cssx({ cssFileName: 'assets/cssx.css' })] };
```

```js
// webpack.config.js
import cssx from '@cssxio/unplugin/webpack';

export default { plugins: [cssx()] };
```

```js
// rspack.config.js
import cssx from '@cssxio/unplugin/rspack';

export default { plugins: [cssx()] };
```

```js
// build.mjs
import cssx from '@cssxio/unplugin/esbuild';
import { build } from 'esbuild';

await build({ entryPoints: ['src/main.ts'], bundle: true, plugins: [cssx()] });
```

## Programmatic API

The main entrypoint exports the low-level `unpluginFactory`, the universal `unplugin` adapter instance, and named callable factories for Vite, Rollup, webpack, Rspack, and esbuild. Most applications should import one platform entrypoint shown above.

```ts
import { transformCssxModule, compileCssxStylesheet } from '@cssxio/unplugin';

const transformed = await transformCssxModule(source, 'src/button.tsx');
const stylesheet = await compileCssxStylesheet([
  {
    id: 'src/button.tsx',
    candidates: transformed?.candidates ?? {},
    origins: transformed?.origins,
    composites: transformed?.composites,
    atomicClasses: transformed?.atomicClasses,
  },
]);
```

`transformCssxModule` returns `null` unless the source module imports the configured CSSX runtime. Otherwise it returns transformed JavaScript, candidate metadata, composite-to-atomic selector metadata, source locations, and a JavaScript source map when the transform creates one. Pass an earlier compatible version 3 source map as its fourth argument to continue that map.

`compileCssxStylesheet` combines module metadata in stable module and utility order, removes duplicate utilities, aliases each winning atomic rule to the composite classes that use it, and returns generated CSS. It also returns a CSS source map when collected metadata includes source locations. `CssxPluginOptions`, `TransformResult`, `IncomingSourceMap`, `CssxSourceModule`, and stylesheet source-map types are exported from the main entrypoint.

## Options

| Option                    | Default                                 | What it does                                                                                                                                                                                                                                            |
| ------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `importSource`            | `@cssxio/cssx`                          | Module specifier that identifies source files to transform. A source file must contain this text; supported sources include JavaScript/TypeScript modules and Vue or Svelte components.                                                                 |
| `mode`                    | inferred                                | Selects `development` or `production` behavior. esbuild requires an explicit development mode.                                                                                                                                                          |
| `buildId`                 | random per process                      | Production suffix shared by generated CSSX class names. Use the same value across independent build processes, or set `CSSX_BUILD_ID`.                                                                                                                  |
| `cssFileName`             | `cssx.css`                              | Relative CSS output path. It must be non-empty, end in `.css`, and stay within the bundler output directory. `[hash]` is replaced with a stable hash of the generated CSS.                                                                              |
| `naming`                  | `serial`                                | Selects generated composite naming: `serial`, `hash`, or source-addressed `source`. Independent of compiler coordination.                                                                                                                               |
| `coordination`            | `memory`                                | Coordinates assignments within one adapter instance (`memory`) or through a persisted manifest (`manifest`).                                                                                                                                            |
| `manifestPath`            | —                                       | JSON file used when `coordination: 'manifest'`. Independent compiler workers must share this path.                                                                                                                                                      |
| `className`               | serial `s…x`                            | Controls atomic naming format, prefix, suffix, and hash length. Production generated names also receive the build scope.                                                                                                                                |
| `classNameAllocator`      | —                                       | Custom allocator for in-process integrations. Omit `className` when supplying one; manifest coordination uses CSSX's persisted allocator instead.                                                                                                       |
| `stableClassNames`        | `false`                                 | Deprecated compatibility alias for `naming: 'source'`; emits source-addressed `d…` composites and overrides serial composite output.                                                                                                                    |
| `stableClassNameStrategy` | `source-location`                       | Chooses source location identities or module-order identities for source-addressed composites. Development adapters select `module-order`.                                                                                                              |
| `debug`                   | `false`                                 | Prints a concise output summary or writes a class/source/selector diagnostic JSON report.                                                                                                                                                               |
| `sourceRoots`             | project root                            | Additional source directories included in project metadata scans, such as linked workspace packages.                                                                                                                                                    |
| `packageStyles`           | `[]`                                    | Published package names whose versioned CSSX style artifacts join the extracted stylesheet. Their declared `styleDependencies` are loaded automatically.                                                                                                |
| `persistentCache`         | `true`                                  | Enables the development-only on-disk source metadata cache. Set to `false` to keep only the in-process HMR cache.                                                                                                                                       |
| `cacheDirectory`          | `node_modules/.cache/cssx/project-scan` | Relative to the project root, or absolute. Directory used for versioned development scan snapshots; remove it to clear the persistent cache.                                                                                                            |
| `sourceMap`               | `true`                                  | Whether to generate a separate CSS source map. Development defaults to `false` to keep warm updates lighter; set `sourceMap: true` to include development CSS maps.                                                                                     |
| `layer`                   | —                                       | CSS layer name that wraps generated CSS. It must be a single valid layer identifier, such as `cssx`.                                                                                                                                                    |
| `theme`                   | —                                       | Inline CSSX `@theme`, static `@utility`, and `@custom-variant` source used while transforming and compiling CSS. The theme is compiled into generated rules; it does not add a global stylesheet.                                                       |
| `themeFile`               | —                                       | Path, relative to the current working directory, to a CSSX theme file containing `@theme`, static `@utility`, and/or `@custom-variant` declarations. It is reread when CSS is generated; adapters watch it as a dependency. Do not use it with `theme`. |
| `policy`                  | —                                       | Optional shared compiler policy. Warnings use the bundler diagnostic hook; configured errors fail the transform. Omit the option to preserve existing behavior.                                                                                         |
| `darkMode`                | `media`                                 | Activates `dark:` utilities with the system color-scheme media query (`media`), `[data-theme=dark]` (`selector`), or a `.dark` ancestor (`class`). Use the selector that matches your theme controller.                                                 |
| `preflight`               | `true`                                  | Adds Tailwind-compatible browser baseline rules before utilities. Set it to `false` only when the application deliberately owns a different global reset.                                                                                               |

The universal adapter validates options when it is created. `theme` and `themeFile` cannot be used together. Invalid CSS paths and layer names fail the build before CSS is emitted. See the [compiler README](../compiler/README.md#project-defined-static-utilities) for `@utility` and [project-defined custom variants](../compiler/README.md#project-defined-custom-variants). CSSX does not process CSS `@import`; place extension declarations in the configured `themeFile`.

### Design-system policy

Policy uses the compiler's parsed candidate and resolved declarations. It is
disabled when `policy` is omitted. The IntelliSense setting
`cssxIntelliSense.policy` accepts this same JSON shape, and the compiler exports
`evaluateCssxPolicy` for editor, CLI, and CI integrations. The built-in CSSX CLI
command consumes this shared contract in CSSX-019.

```ts
import cssx from '@cssxio/unplugin/vite';

cssx({
  policy: {
    rules: {
      arbitraryColors: 'error',
      arbitrarySpacing: 'warn',
      allowedTypography: { severity: 'error', allow: ['text-sm', 'text-base', 'font-semibold'] },
      allowedZIndex: { severity: 'error', allow: ['z-0', 'z-10', 'z-50'] },
      deprecatedUtilities: {
        severity: 'warn',
        replacements: { 'text-opacity-50': 'text-black/50' },
      },
    },
    exceptions: [
      {
        ruleId: 'cssx/arbitrary-colors',
        candidate: 'bg-[#ff0000]',
        source: 'src/LegacyBanner.tsx',
        reason: 'Replace this legacy brand value after the asset migration.',
      },
    ],
  },
});
```

`arbitraryColors` checks resolved color declarations; `arbitrarySpacing` checks
resolved spacing and sizing declarations. Direct references such as
`bg-[var(--color-brand)]` are accepted when that token exists in the configured
theme. A named project `@utility` is treated as a semantic abstraction. The
typography and z-index allowlists contain exact utility names without variants;
variants retain the same policy result. `deprecatedUtilities.replacements`
maps exact utility names to human-readable replacement guidance, including
utilities that the current compiler no longer emits.

Each exception matches one exact rule ID, complete candidate, project-relative
source path, and non-empty reason. Wildcards and global suppressions are
rejected. Applied exceptions appear in the evaluator's `suppressions` array.
`evaluateCssxPolicy({ candidates, theme, policy })` returns JSON with
`schemaVersion: 1`, source-located diagnostics, suppressions, and error/warning
counts. Build integrations turn `error` findings into failed transforms and
forward `warn` findings through the bundler. IntelliSense uses the same
evaluator and rule IDs, so editor results match build results.

CSSX emits the Tailwind-compatible browser baseline by default, so utility
migrations retain box sizing, inherited typography, link treatment, and native
form-control normalization. Set `preflight: false` only when an existing app
stylesheet deliberately owns different global element styles.

### Composing styles from packages

For linked workspace packages, add their source directories to `sourceRoots`.
CSSX scans their source alongside the app, so recipes and utilities use the
consumer's theme and class-name allocator. Source packages must import the
configured CSSX runtime (`@cssxio/cssx` by default). With Next.js, `sourceRoots`
may be project-relative or absolute.

```ts
import cssx from '@cssxio/unplugin/vite';

export default {
  plugins: [cssx({ sourceRoots: ['../packages/tokens/src', '../packages/ui/src'] })],
};
```

For published packages, compile the package styles once and ship a small
data-only manifest beside the CSS. Point the package's `package.json` at the
manifest and include both files in the published `files` list:

```json
{
  "name": "@acme/ui",
  "version": "1.2.0",
  "cssx": { "manifest": "./dist/cssx.styles.json" },
  "files": ["dist"],
  "sideEffects": ["./dist/cssx.css"]
}
```

The manifest format is versioned. `namespace` must be the package's CSSX
`className.prefix` and end in `-`. Every generated class must start with that
prefix. `classes` maps every generated selector used by exported recipes to a
lowercase SHA-256 digest of its normalized declarations. `tokens` lists the
consumer theme tokens and the package defaults used to compile the artifact.
Every token needed by the package must be present in the consumer theme. The
consumer value wins; when the theme uses inline output, CSSX emits the
referenced token values as custom properties for the package CSS. Package
artifacts use unprefixed theme token names; consumer `@theme` variable prefixes
are rejected when package tokens are configured.

```json
{
  "formatVersion": 1,
  "package": { "name": "@acme/ui", "version": "1.2.0" },
  "namespace": "acme-ui-",
  "tokens": { "--color-brand": "#234567" },
  "styleDependencies": ["@acme/tokens"],
  "classes": {
    "acme-ui-button": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
  },
  "recipes": { "button": ["acme-ui-button"] },
  "styles": ["./dist/cssx.css"]
}
```

`styleDependencies` names packages whose styles must precede this package's
styles. Their installed package must also publish a CSSX manifest. CSSX walks
that dependency list in order, rejects cycles and missing manifests, and
deduplicates byte-identical CSS files. It diagnoses unsupported manifest
formats, package name/version mismatches, conflicting token defaults, reused
class namespaces, and generated class collisions. Use the
`CSSX_PACKAGE_STYLE_FORMAT_VERSION` export when a package build script needs to
write the format version.

Select the package roots at the consumer's CSSX plugin. Declared style
dependencies are loaded automatically:

```ts
import cssx from '@cssxio/unplugin/vite';

export default {
  plugins: [cssx({ packageStyles: ['@acme/ui'] })],
};
```

Package JavaScript is never imported to discover styles. `packageStyles` is an
explicit inclusion list, so styles stay in CSSX's emitted stylesheet when a
component is dynamically imported or supplied as an external component. Do not
list packages that the app does not use. If an application imports a package's
CSS file directly instead, list that CSS file in the package's `sideEffects`
field so JavaScript tree-shaking preserves it. Published package styles are
compiled once and are not recompiled against consumer utilities; only their
declared token values follow the consumer theme. Use source consumption when
package utilities or theme-defined recipes must be recompiled by the app.

Use the same `packageStyles`, package versions, and CSSX theme in server and
client builds. This gives SSR and hydration the same package style order and
generated CSS. The current package-artifact workflow emits package styles into
the shared CSS asset; route-specific CSS extraction is handled separately.

## Extracted CSS

Each production adapter collects CSS from the source files used by the final build. It does not create a CSS file when no used file has CSSX utilities. The default file is `cssx.css`. Set `cssFileName` to use another relative path. CSSX emits one composite class in markup for each static style composition while sharing declarations across composite selectors in the stylesheet.

For legacy `stableClassNames: true` with webpack or Rspack, CSSX scans the project source tree before emitting its public stylesheet. The Next.js integration owns the source preparation pass and does not require consumers to add a scanner, asset remapper, stylesheet link, or plugin hook.

The Rollup-compatible adapters retain transformed module metadata until `generateBundle`, then emit CSS and its map as build assets. The webpack and Rspack adapters retain metadata on native modules and emit assets at the additions stage of `processAssets`. The direct esbuild adapter enables the metafile, removes data for source files absent from it, and generates CSS in `onEnd`.

When `sourceMap` is enabled and source locations are available, generated CSS has a separate `.css.map` file and a source-map comment. Each mapping points to the source module location of the static utility string that created the rule; a shared generated fragment can map to several source expressions. Source identifiers are project-relative when possible, external paths are reduced to opaque labels, and source contents are not embedded. `transformCssxModule` can accept and return JavaScript source maps for build tools that provide a compatible input map.

Development HTML shows authored utility names such as
`p-4 hover:bg-blue-600`. Fully overridden utilities are omitted from a static
composition. A utility with literal whitespace uses a safe alias because HTML
splits class tokens at whitespace. If another stylesheet defines the same
utility selector, normal CSS cascade rules apply.

The development stylesheet stream updates CSS independently of JavaScript.
Edits that change a class string also need JavaScript HMR. After a successful
static watch build, CSSX refreshes browsers connected to that output when its
CSSX source signature changes. Keep the generated stylesheet in the initial
document so CSS is available before the first update.

CSS source maps are off by default during development to reduce stylesheet compilation time and memory use. Set `sourceMap: true` when you need to debug generated CSS mappings; production keeps the default source map behavior.

Resource use is bounded during development. The shared project scanner opens at most 64 directory watchers across all active CSSX projects in one process. Vite and esbuild use a native fast path capped at eight additional directory watchers; they watch directories rather than individual files and fall back to the bundler watcher if native watching fails or reaches the cap. Vite coalesces duplicate notifications and stylesheet compiles, transforms at most four changed modules concurrently, and caps distinct in-flight paths at 256. Rollup prepares CSS-only updates in its existing `watchChange` hook before scheduling the rebuild and serializes at most 256 pending changed modules through one queue. The scanner caps pending paths at 256, coalesces overflow into one reconciliation, and processes changed modules sequentially. Stopped coordinators release their metadata cache; at most eight inactive project snapshots are retained. Fixed-size digests avoid retaining full source text for edit checks. Vite keeps at most 64 prepared digests; Rollup and esbuild each cap prepared transforms at 64 entries and 16 MiB of estimated retained transform data. The Next.js stylesheet stream accepts at most 64 browser clients per app and keeps only the newest update queued for a slow client.

If a Vite-powered SSR framework skips Vite's HTML transform hook, CSSX injects its bridge in the rendered response. The fallback buffers at most 1 MiB and 4,096 chunks per response, with at most eight responses buffered at once; oversized or excess responses pass through without injection.

The 100 ms goal measures a warm existing-style save until the changed computed style is visible after the next animation frame. It does not include cold startup, newly introduced call sites, JavaScript edits, full-theme changes, or composition-structure changes. Run `pnpm benchmark:dev-hmr` for the cached compiler benchmark and `pnpm test:hmr` for browser save-to-visible benchmarks across esbuild, Rollup, Webpack, and Rspack. Vite and Next.js browser benchmarks run in the visual test matrix. Compiler timing alone is not a browser save-to-visible measurement.

With esbuild, `outdir` places CSS below that directory. `outfile` places it beside the output file. Without either option, it is placed below the working directory. With `write: false`, CSS and its map are appended to esbuild's in-memory `outputFiles`; otherwise they are written to disk. A later esbuild build removes CSS files that CSSX wrote when no utilities remain.

See the [workspace README](../../README.md) for CSSX syntax, supported utilities, and current exclusions.
