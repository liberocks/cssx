# Expo example

This fixture uses Expo SDK 58 and the same `@cssxio/react-native` API as bare
React Native. Run `pnpm export:android` and `pnpm export:ios` to validate both
production bundles without requiring a simulator.

## Shared web and native recipe

`src/design-system/recipe.ts` is the shared source for the brand tokens, button
recipe, and typed dynamic choices. The target adapters deliberately stay
separate:

- `src/design-system/web.ts` compiles CSS using the public
  `@cssxio/compiler` API. Its `hover:` rules and transition utility are added
  only by the web override map.
- `src/design-system/native.ios.ts` and `native.android.ts` compile React
  Native style objects using the public `@cssxio/react-native` API. Expo picks
  the matching module automatically, and each adapter uses a literal map so
  the React Native Babel plugin can precompile it. The corner radius is an
  explicit target override.
- `selectButtonStyles()` selects shared static recipe branches. The app uses
  the same selection on native and changes intent and size as its count changes.

The color tokens point to CSSX's named `blue-600` and `blue-700` palette
utilities. Spacing and radius tokens point to the shared utility scales. If a
token changes, update both native literal maps and keep their parity checks
passing before adding a different target value.

The target override maps are in `recipe.ts`. Put browser selectors only in
`webButtonOverrides`; put React Native platform variants only in
`nativeButtonOverrides`. Expo's bundled maps mirror that shared recipe and are
checked against the runtime native compiler output. Never merge the web map
into native compilation: native CSSX intentionally throws for browser-only
selectors and unsupported declarations so a platform mismatch cannot
disappear silently.

Web output is checked as CSS declarations and selector behavior. Native output
is checked as React Native style properties and per-platform values. The two
reference checks describe equivalent design intent; they do not require
pixel-identical rendering.

Run the focused dual-target contract tests from the repository root:

```sh
pnpm exec vitest run --maxWorkers=2 packages/react-native/src/interoperability.test.ts
pnpm typecheck
```

Run the Expo bundler integration from this directory:

```sh
pnpm test
```

That command exports Android and iOS bundles and then checks the generated
artifacts.
