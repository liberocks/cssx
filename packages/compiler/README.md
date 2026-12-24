# @cssxio/compiler

`@cssxio/compiler` builds static utility strings without a source transform or build tool adapter.

```ts
import { compileStyleMap, serializeCss } from '@cssxio/compiler';

const result = await compileStyleMap({
  card: 'p-5 bg-white hover:bg-gray-50',
});

const className = result.classNames.card;
const css = serializeCss(result.rules, { layer: 'cssx' });
```

## Class names

When using `compileStyleRecords()` in a development transform, set
`sourceClassNames: true` to retain authored class tokens. Pass the resulting
candidates to `compileSourceUtilities()`. Supply the class mapping entries for
utilities with literal whitespace as aliases so those utilities can be
represented by one HTML class token.

The style-map compiler APIs accept `className`. By default CSSX uses compact,
collision-free serial names: `s0x`, `s1x`, and so on.

Compiler integration authors can use `composeSource()` to retain
authored class tokens while composing the surviving helper atoms. Pair it with
`recordComposition()` to track source candidates by selector and
`liveTraces()` to remove traces for selectors that dead-style pruning
removed. These lower-level helpers support build adapters; application code
should use `compileStyleRecords()` and `compileSourceUtilities()`.

Static style maps also default to `reusabilityBudget: 'auto'`. CSSX shares
profitable groups of utilities between repeated styles and leaves each style
with a residual class when that is cheaper. The bounded deterministic planner
estimates transfer savings across compiled runtime class metadata and rendered
HTML, then accounts for the CSS selector aliases those fragments add. Its
selection is Brotli-oriented; the benchmark suite measures raw, gzip, and
Brotli output because compression results vary by workload. One-atom residuals
stay as their original atom class, and non-profitable groups are not selected.
The complementary-group search examines at most 256 ranked candidates.

Use `0` and `100` as reference modes when comparing output: `0` emits one
complete composite for each unique static composition, while `100` emits only
the winning atomic classes and disables fragment reuse.

```ts
const result = await compileStyleMap(styles, { reusabilityBudget: 0 });
```

The transfer comparison benchmark includes four shared routes and reports CSS,
HTML, and compiled runtime JavaScript separately, plus initial-route and
cached all-route totals. Run it with `pnpm benchmark:optimizer small` (or
`medium` / `large`); its browser parity preflight runs before measurement and
the machine-readable report and raw assets are saved under ignored
`/docs/roadmap/`.

```ts
const result = await compileStyleMap(
  { card: 'p-5 bg-white' },
  {
    className: {
      variant: 'serial',
      prefix: 'app-',
      suffix: '-v1',
    },
  },
);
// Atomic and composite names: app-0-v1, app-1-v1, …, app-z-v1, app-A-v1, …, app-10-v1
```

`serial` is a collision-free, case-sensitive base-62 counter for the complete
compilation: `0` through `9`, then `a` through `z`, then `A` through `Z`, then
`10`. Its default prefix and suffix are `s` and `x` (`s0x`, `s1x`, …). When
both affixes are explicitly blank, CSSX uses decimal serial names and escapes
digit-leading selectors. The `prefix` gives it a project namespace. Choose the stable content-hash `random` variant when that better
fits your build; set
`length` to fix the hash fragment length when you need a smaller output:

```ts
{ className: { variant: 'random', prefix: 'app_', suffix: '_v1', length: 5 } }
// app_0p4jd_v1
```

CSSX resolves collisions deterministically for random names. A fixed random
length must have enough base-36 combinations for every generated atomic and
composite class; otherwise compilation fails instead of reusing a class name.
`length` applies only to `random`, and a non-empty `prefix` must be a safe CSS
identifier prefix. Prefixes and suffixes work with both variants.

When you compile independent maps that share one stylesheet, create one
allocator and pass it as `classNameAllocator` to every call, including
`composeCompiledStyles`. This keeps serial values unique across those calls.

```ts
const classNameAllocator = createClassNameAllocator();
const first = compileStyleRecords({ button: 'p-4' }, { classNameAllocator });
const second = compileStyleRecords({ card: 'bg-white' }, { classNameAllocator });
```

## API

### High-level compilation

- `compileStyleMap(input, options?)` asynchronously compiles one object of style names to static utility strings. It returns `CompileResult`, containing compiled runtime `styles`, one composite class in `classNames` for each style key, internal candidate metadata, and zero or one `CssxRule` with the generated CSS. `options.theme` is optional CSSX `@theme` input.
- `compileStyleMaps(inputs, options?)` asynchronously compiles named style maps together. It returns `CompileMapsResult`, with a `styleMaps` result for each input and shared CSS `rules`. Shared keyframes and property registrations are emitted once.
- `serializeCss(rules, options?)` removes duplicate rule CSS, sorts it for stable output, and joins it into one string. Set `options.layer` to wrap non-empty output in `@layer <layer>{...}`.

### Lower-level compilation

- `compileUtilities(candidates, className, themeCss?)` asynchronously emits CSS for unique utility candidates. `className` is called once per distinct candidate and must return one or more safe, space-separated CSS class names. The result is `UtilityCompilation`: `css` includes everything, `prefixCss` contains theme and shared resources, `entries` lists emitted utility CSS in output order, and `classes` maps candidates to the callback result.
- `describeUtilityRecipe(candidateSource, theme)` returns `UtilityRecipe` for one already-resolved `CssxTheme`. It includes declaration `atoms`, required keyframes and property registrations in `resources`, and atom-level semantic `writes`.
- `compileStyleRecords(input, options?)` returns `CompiledStyleRecordMap` for one static style map. Its `styles` are runtime records, `classes` maps candidates to generated classes, and `candidates` preserves each style's parsed utility list.
- `compileStyleRecordMaps(inputs, options?)` returns `CompiledStyleRecordMaps` for several maps. It uses one class-name namespace and exposes the shared `classes` map.
- `composeSource(styles, state)` composes development style records while preserving authored class names. It records the resulting source trace in `state`.
- `recordComposition(className, candidates, state, composite?)` records the candidates contributed by each class token. Development mode also retains the complete source order for debug reports.
- `liveTraces(state)` returns only source traces that still reference a live composite or fallback selector.
- `classifyUtility(candidate)` returns a `UtilityConflictRecord` with the candidate's variant `scope`, write `group`, and cleared `conflicts`, or `null` when it cannot be composed safely.
- `mergeCompiledStyles(styles)` applies `CompiledStyle` records from left to right and returns the final class string. Later utilities clear conflicting earlier groups in the same scope.
- `evaluateCssxPolicy({ candidates, theme, policy })` applies shared design-system rules to parsed candidates and resolved declarations. Its JSON result contains source-located diagnostics, applied exceptions, and a count summary.
- `validateCssxPolicy(policy)` validates the serializable policy configuration. `assertCssxPolicy(policy)` throws an actionable configuration error when the object is invalid.

### Types

- `CompilerOptions` configures high-level compilation. Its optional `theme` is CSSX `@theme` input, `className` controls generated class naming, and `reusabilityBudget` controls static class sharing.
- `StyleCompilerOptions` configures compiled record generation with the same optional `theme`, `className`, and `reusabilityBudget` inputs.
- `ClassNameOptions` defaults to `serial` names with an `s` prefix and `x` suffix. It can select `random` (stable hash), set a shared `prefix` or `suffix`, and set the random hash `length`.
- `ClassNameAllocator` maintains one collision-free naming namespace across independent compiler calls. Create one with `createClassNameAllocator(options?)`.
- `CssxRule` contains a stable generated `className` and its full `css`.
- `CompileResult` contains one map's `styles`, composite `classNames`, `rules`, generated atom `classes`, and parsed `candidates`.
- `CompileMapsResult` contains compiled `styleMaps` and shared `rules`.
- `CompiledStyle` is an opaque ABI-v2 runtime style record marked by `$$css`; `c` stores its composite class and `_` stores ordered `CompiledUtility` fallback records.
- `CompiledUtility` is the compact tuple used by `CompiledStyle`: class name or clear marker, scope, group, then conflict groups.
- `CompiledStyleRecordMap` contains one map's `styles`, candidate `classes`, and parsed `candidates`.
- `CompiledStyleRecordMaps` contains named `styleMaps` and their shared `classes`.
- `SourceCompositionState` stores selector-to-candidate mappings and development traces used by compiler integrations.
- `SourceCompositionTrace` keeps rendered class tokens and complete source candidate order for one development composition.
- `UtilityConflictRecord` describes a composable utility's `scope`, primary `group`, and `conflicts`.
- `UtilityDeclaration` is one emitted CSS declaration. It can include selector, at-rule, and semantic metadata for atomization and composition.
- `UtilityCompilation` is the result of `compileUtilities`, with complete `css`, shared `prefixCss`, ordered `entries`, and candidate `classes`.
- `UtilityCssEntry` contains one source `candidate` and the `css` emitted for it.
- `UtilityRecipe` describes one candidate's declaration `atoms`, shared `resources`, and semantic `writes`.
- `UtilityRecipeResources` lists required `keyframes` and registered custom `properties`.
- `UtilityWriteSet` names one atom's semantic `group` and `conflicts`.
- `CssxTheme` is resolved theme data: `tokens`, `keyframes`, project-defined `utilities` and `customVariants`, output `mode`, and variable `prefix`.
- `ThemeOutputMode` is `inline`, `reference`, or `static`. Inline output writes resolved values in rules; reference and static output emit only variables used by compiled CSS and their transitive dependencies.
- `serializeThemeTokens(theme, css)` emits the theme variable declarations required by CSS that references the theme. It is used by integrations that combine compiler output with precompiled package CSS.

### Design-system policy

Policy settings are optional and shared by build plugins, IntelliSense, and
CLI integrations. Omit `policy` or set a rule to `off` to keep that rule
inactive. The evaluator accepts the compiler's parsed theme so every tool uses
the same candidate parser and declaration resolver.

```ts
import { evaluateCssxPolicy, parseTheme } from '@cssxio/compiler';

const policy = {
  rules: {
    arbitraryColors: 'error',
    arbitrarySpacing: 'warn',
    allowedTypography: { severity: 'error', allow: ['text-sm', 'font-semibold'] },
    allowedZIndex: { severity: 'error', allow: ['z-10', 'z-50'] },
    deprecatedUtilities: { severity: 'warn', replacements: { 'text-opacity-50': 'text-black/50' } },
  },
  exceptions: [
    {
      ruleId: 'cssx/arbitrary-colors',
      candidate: 'bg-[#ff0000]',
      source: 'src/LegacyBanner.tsx',
      reason: 'Temporary exception during brand asset migration.',
    },
  ],
} as const;

const report = evaluateCssxPolicy({
  candidates: [{ candidate: 'bg-[#ff0000]', location: { source: 'src/LegacyBanner.tsx', line: 8, column: 14 } }],
  theme: parseTheme('@theme { --color-brand: #123456; }'),
  policy,
});
```

Rule IDs are stable `cssx/...` strings. Diagnostics use zero-based source
coordinates, candidate text, severity, remediation, and an optional replacement.
Exceptions must match one complete candidate, one exact workspace-relative
source path, and one rule ID; a reason is required. Wildcards and unscoped
exceptions are invalid. Suppressed findings remain visible in the report's
`suppressions` array. Named `@utility` definitions are semantic abstractions;
arbitrary color and spacing checks inspect the declarations the compiler
resolved. A direct reference to one declared theme token is accepted. Policy
does not change CSS generation or runtime behavior.

`theme` is CSSX `@theme`, `@utility`, and `@custom-variant` input added to the default theme. CSSX validates it, resolves token references while building, and rejects invalid declarations, unsafe values, missing tokens, and circular references. Custom color and breakpoint tokens can define utility values without adding global CSS.

### Project-defined static utilities

Add a project-owned `@utility` block to the same `theme` string or to the
configured `themeFile`. The candidate is available to explicit CSSX inputs
such as `sx()`, `create()`, and `compileStyleMap()`:

```css
@theme reference {
  --color-brand: #67e8f9;
}

@utility scrollbar-hidden {
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}
```

The supported definition name is a lowercase static name such as
`scrollbar-hidden`. A definition contains CSS declarations and may contain
one level of nested selectors. Each nested selector must begin with exactly
one `&`; selector lists are not supported. CSSX applies existing variants to
both root and nested rules, so `hover:scrollbar-hidden` works. A custom
definition takes precedence over a built-in utility with the exact same name.
Custom rules use the normal utility output and configured CSS layer, after the
built-in utility groups. They compose with built-ins that write different CSS
channels; CSSX does not infer property-level conflicts between a custom rule
and a built-in rule.

Functional definitions such as `icon-*`, nested at-rules, deeper selector
nesting, selector lists, and CSS `@import` are rejected. `themeFile` is the
extension file CSSX reads and watches; it is not a CSS import processor. Put
`@theme`, `@utility`, and `@custom-variant` declarations directly in that file. CSSX parses these blocks
as CSS data and does not run JavaScript configuration, Tailwind plugins, or
other arbitrary code. Custom utility values may reference a simple theme
variable with `var(--token)`; reference and static output modes apply the
configured variable prefix, while inline mode resolves known theme tokens.

### Project-defined custom variants

Register a selector template in the same `theme` string or `themeFile`:

```css
@custom-variant data-open (&:where([data-state="open"]));
```

Use its exact name before a utility in explicit CSSX authoring, for example
`data-open:bg-brand`. The selector template must be one static selector with
exactly one real `&` nesting marker and a trailing semicolon. CSSX replaces that
marker with the current generated class selector, including any pending
pseudo-element suffix. Balanced attributes, pseudo-classes and functional
pseudo-classes such as `:where()` are supported. Selector lists, at-rules,
declarations, braces, control characters, empty selectors, malformed escapes,
and zero or multiple nesting markers are rejected with source-located errors.

The template's authored specificity is preserved. Use `:where()` when the
state condition should add zero specificity; without it, the condition's
specificity participates normally in the cascade. For `group-<name>` and
`peer-<name>`, define `<name>` once and CSSX applies that selector to the
literal `.group` or `.peer` marker inside `:where()`. The group form targets
descendants; the peer form targets following siblings. These wrappers keep
structural marker specificity at zero. CSSX does not rewrite or remove the
marker classes from the input style string.

Custom exact names are resolved before dynamic selector families, so a custom
`data-open` definition replaces the built-in `[data-open]` meaning for that
exact candidate. Duplicate custom names fail. Fixed built-in names such as
`hover`, `focus`, `dark`, `rtl`, `ltr`, and configured responsive names are
reserved and cannot be redefined. Custom variant order is preserved as written
when multiple custom or selector variants compose. Existing built-in media,
support, dark, breakpoint, and direction variants continue to compose around
the resulting selector. Arbitrary `[@container ...]` conditions are supported;
put the condition in the candidate rather than inside a custom selector
definition.

CSSX treats `themeFile` as the watched extension input from CSSX-006. It reads
`@custom-variant` declarations directly and does not process CSS `@import`.
Custom definitions do not execute JavaScript or plugin code.

## Tailwind 4.3.3 conformance

The compiler includes checked-in semantics for every static candidate in the
pinned Tailwind CSS 4.3.3 IntelliSense snapshot. Tailwind is used only to
regenerate that reviewed data during development; it is not a runtime, build,
or published dependency. CSSX also accepts its `@theme` tokens and safe
arbitrary property/value/selector forms. Tailwind plugins, legacy JavaScript
configuration, and Tailwind `@utility` or `@variant` extensions are excluded.

## Motion compilation

CSSX emits motion as native CSS declarations and at-rules. Transition and
animation longhands compose independently with shorthands; a later shorthand
resets its components, while a later longhand preserves the earlier shorthand
and overrides only that component. Referenced keyframes come from compiled
recipe declarations and are emitted once.

`motion-safe:` and `motion-reduce:` emit reduced-motion media queries.
`starting:` emits `@starting-style`. Scroll/view timeline, animation range, and
View Transition utilities are wrapped in property-specific feature queries.
`vt-old-[target]:`, `vt-new-[target]:`, `vt-group-[target]:`, and
`vt-image-pair-[target]:` emit terminal pseudo-element selectors intended for a
class on the document element.

The compiler does not add a motion runtime. It does not observe elements,
delay removal, interpret gestures, run spring simulations, project layout, or
initiate View Transition transactions. Spring utilities resolve to static
`linear()` easing tokens.

CSSX keeps property atoms internally when dynamic composition may need to
replace one channel, such as `px-4` followed by `pr-2`. Static style keys and
locally resolvable compositions still expose one composite class.

Historical compatibility references are documented in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

# Compiler build integrity

Each compiler build writes `dist/BUILD_MANIFEST.json`. It stores a SHA-256
hash for the source files and each published file. The package check compares
the manifest with the generated files before publishing.
