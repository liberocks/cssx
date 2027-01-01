# Compatibility and support contract

This file describes the support evidence and public artifact rules in the
current checkout. The CI matrix is the set of combinations tested by this
repository; it does not promise support for every version or runtime.

## API stability labels

CSSX packages are currently pre-1.0. Treat a minor-version update as
potentially breaking and read `CHANGELOG.md` before upgrading. Patch releases
are intended to preserve behavior. The project will document a migration path
when a public API or artifact changes.

| Label            | Meaning                                                                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Supported**    | Public package surface with the tests and compatibility notes listed here.                                                                             |
| **Experimental** | May change or be removed without the compatibility promise for supported APIs. Do not build a production dependency on it without accepting that risk. |
| **Example only** | Demonstrates an integration; it is not a separately supported adapter or package API.                                                                  |

The runtime exports `create`, `props`, `sx`, and `variants` from
`@cssxio/cssx`. No runtime export currently carries an experimental label.
`@cssxio/compiler-native` is the **experimental, optional analyzer package**:
it accelerates selected source-analysis paths, is not required to use CSSX, and
must retain a tested fallback when its binary is unavailable. The Effect UI
integration is an **example-only** integration pinned to an upstream snapshot;
it is not a promise of compatibility with arbitrary Effect UI releases.

Use package-root exports documented in each package README. Undeclared package
subpaths and repository-internal modules are not part of the consumer contract.

## Published destinations

The release planner in `scripts/release-plan.mjs` is the source of truth for
package names, package directories, and registries.

| Destination         | Packages                                                                                                                                                               | Notes                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| npm                 | `@cssxio/compiler`, `@cssxio/formatter`, `@cssxio/compiler-native`, `@cssxio/babel-plugin`, `@cssxio/cssx`, `@cssxio/html`, `@cssxio/react-native`, `@cssxio/unplugin` | `@cssxio/compiler-native` is optional and platform-specific.        |
| VS Code Marketplace | `cssx-intellisense`                                                                                                                                                    | Published with the Marketplace OIDC flow. It is not an npm package. |
| Not published       | `@cssxio/docs`, examples, benchmarks, and `examples/vite/packages/ui`                                                                                                  | The docs package and example UI package are private.                |

Do not add, rename, or publish a package without explicit maintainer approval.
If the release planner, release workflow, or package registry changes, update
this table and `RELEASE.md` together.

## Versioned artifacts

| Artifact                            | Compatibility rule                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compiled styles                     | The runtime and compiler use the `$$css: 2` compiled-style ABI. Keep the CSSX compiler, transform, and runtime versions within the dependency ranges prepared by the release workflow, then rebuild application output after upgrading.                                                                                                               |
| `.cssx/classnames.json`             | The versioned allocator manifest records compiler ABI and naming options. A valid version 1 snapshot upgrades to version 2; unknown versions, malformed entries, changed naming options, and a different compiler ABI fail instead of silently resetting. Remove it only when deliberately rebuilding every artifact that shares the allocator.       |
| `cssx-build` class-name session map | Format version 3 stores the configured generated-name length and reservations. Length defaults to 3 and accepts 2 through 32; names match `[A-Za-z_][A-Za-z0-9_-]{length-1}`. Version 1 five-character and version 2 four-character sessions are rejected with a migration message; remove the session directory and rerun discovery before emission. |
| Vite `cssx-chunks.json`             | `formatVersion: 1`; deploy the manifest with the CSS and JavaScript from that same build. Chunk stylesheet extraction is Vite-only. The manifest helps an adapter find CSS assets; it does not upload files, rewrite HTML, or manage asset retention.                                                                                                 |
| Published package style manifest    | The format is exported as `CSSX_PACKAGE_STYLE_FORMAT_VERSION`. A consumer must opt into `packageStyles`; package name/version, manifest format, namespace, token and class contracts are validated. Use the same package versions and theme for server and client builds.                                                                             |

For an artifact format change, bump its format version, preserve a documented
reader or migration path where feasible, add compatibility fixtures, and update
the package contract checks before release.

## CI-tested combinations

The main CI workflow pins Node `22.23.4` and pnpm `12.30.1`. Its platform
checks run sequentially in one job per OS to reduce hosted-runner demand. The
macOS platform job uses the `macos-15` ARM64 runner required by the native
analyzer package. The required `format`, `lint`, `coverage`, and `verify`
status names are retained as lightweight gates that report the bundled job
result.

| Surface                          | CI coverage                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web adapters                     | Astro, Gatsby, Next.js, React, Vite, Remix, Solid, and Effect UI in development and production on Ubuntu, macOS 15 ARM64, and Windows. Effect UI uses a pinned snapshot.  |
| Svelte and SvelteKit             | Svelte 5 Vite builds exercise bundled and chunk CSS; a SvelteKit route build verifies prerendered output and generated CSS in Ubuntu CI.                                  |
| Package-manager consumers        | npm, pnpm, Yarn, and Bun on Ubuntu, macOS 15 ARM64, and Windows using packed-package fixtures.                                                                            |
| Electron                         | Linux, macOS 15 ARM64, and Windows; Linux runs under Xvfb with the sandbox enabled.                                                                                       |
| React Native package and example | Linux, macOS 15 ARM64, and Windows bundle checks. Android emulator and iOS simulator runtime checks run in the separate scheduled/manual `React Native runtime` workflow. |
| Expo                             | Linux CI example install and test.                                                                                                                                        |
| Native analyzer binary           | Linux x64, macOS arm64, and Windows x64 packages; unsupported platforms use the documented fallback.                                                                      |
| Browser integration              | Chromium checks for shadcn parity, Vite development/production output, and the production hybrid SSR/SSG fixture.                                                         |

These are tested combinations, not a guarantee for every framework release,
browser, architecture, or deployment provider. Follow the lockfile and workflow
for each starter. Update this matrix whenever CI coverage changes.

## Platform limits and unsupported patterns

- CSSX extracts static strings passed to its explicit APIs. A class assembled
  from an arbitrary runtime value has no generated CSS unless its utility is
  present in a statically analyzable CSSX call. Compose known classes with
  `sx()` and use a CSSX `@utility` or theme token for reusable custom styles.
- The CSSX utility compiler does not load Tailwind configuration, execute
  Tailwind plugins, process Tailwind `@apply`, or follow CSS `@import`.
  Keep host-owned stylesheets in the host build and pass their class names
  through unchanged.
- CSSX's static utility extension grammar does not support functional utility
  names, selector lists, nested at-rules, or nesting deeper than one `&` level.
  See the [compiler extension contract](packages/compiler/README.md#project-defined-static-utilities).
- `@cssxio/html` styles the classes present when its runtime starts. It does
  not observe later DOM insertions. Use a build adapter for hydrated apps or
  bundle `start({ theme })` yourself when the host needs a custom theme.
- React Native supports native-mappable layout, spacing, sizing, color,
  typography, border, transform, and `ios:`/`android:` variants. Browser-only
  selectors, media queries, grid, tables, filters, masks, CSS variables, and
  unrepresentable CSS values fail at build time. See the
  [React Native contract](packages/react-native/README.md).
- In shadcn migrations, the host app retains React components, primitives,
  plugin output, external CSS, and accessibility behavior. Tailwind plugin
  utilities, `@apply`, `tailwind-merge`, `clsx`, and dynamic scanning are not
  provided by CSSX. See the
  [shadcn compatibility guide](packages/docs/src/docs/en/utilities/shadcn-compatibility.astro).
- SSR deployments that use chunk CSS must read the Vite manifest and emit the
  required route stylesheet links. CSSX does not inspect a request, choose a
  route, or configure a CDN. The
  [Vite deployment guide](packages/docs/src/docs/en/getting-started/vite-chunk-css.astro)
  and CI hybrid fixture show the contract.

For measured performance limitations and their exact workload, read the
current local benchmark evidence recorded by `tasks/CSSX-022.md` and the
benchmark gates in `RELEASE.md`.
