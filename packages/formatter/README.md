# `@cssxio/formatter`

CSSX-aware utility ordering and whitespace formatting for JavaScript and
TypeScript source files. The optional Rust analyzer finds formatter-safe source
ranges. The existing CSSX compiler metadata and TypeScript sorter remain the
single source of truth for utility order and CSSX conflict behavior.

## Install

```sh
pnpm add -D @cssxio/formatter
```

Run the CSSX formatter before Oxfmt or Prettier:

```sh
pnpm exec cssx-format --write .
pnpm exec oxfmt --write .
```

## Agent and CI CLI

The same package also installs a `cssx` command. Its validation and inspection
commands are read-only and run without prompts, so they can be used from CI or
by an agent. No bundler configuration is executed.

```sh
pnpm exec cssx validate --json
pnpm exec cssx explain 'hover:bg-primary/90' --json
pnpm exec cssx tokens --json --theme src/theme.css
pnpm exec cssx inspect src/components/Button.tsx --json --theme src/theme.css
pnpm exec cssx analyze --json src
```

`validate` and `analyze` scan the current project when no path is given. They
scan JavaScript and TypeScript source files and only inspect static strings in
`sx()` calls imported from `@cssxio/cssx`. Named aliases and namespace imports
are followed; locally shadowed functions, ordinary `className` values, dynamic
expressions, and runtime strings are not interpreted as CSSX styles. Use
`--import-source <specifier>` for a project configured with a different runtime
specifier. Pass `--theme <file>` with one standalone CSSX theme file and
`--policy <file>` with a JSON policy document when those project inputs are
needed. By default, commands use the compiler's built-in theme and no policy.
The CLI never reads or evaluates JavaScript bundler configuration.

Every `--json` command writes exactly one JSON value to stdout and sends no
progress or diagnostic text there. Reports use `schemaVersion: 1`; the
published JSON Schema is
[`schemas/cli-report-v1.schema.json`](schemas/cli-report-v1.schema.json).
Files, tokens, candidates, and diagnostics have deterministic ordering.
Diagnostic ranges use zero-based line and column positions, matching the
compiler's policy report. Diagnostics include a stable code, severity, message,
file and source range when available, candidate, and replacement suggestion
when the shared policy provides one.

Exit codes are stable: `0` means no blocking findings (`warn` policy findings
are allowed), `1` means a source parse error, unsupported utility, or policy
error was found, and `2` means usage, file, theme, or policy configuration
failed. An unsupported utility is a warning because CSSX passes its runtime
class through without generating CSS; it still makes validation exit `1` so an
agent or CI job can choose to correct it.

`explain` reports the compiler-resolved declarations and required shared
resources for one candidate. `tokens` lists the resolved theme variables.
`inspect` reports candidates and declarations in one file. `analyze` counts
repeated static candidates and lists unsupported candidates; it is a frequency
heuristic only and does not claim CSS byte or runtime savings. None of these
commands edits source or creates a repair patch. An agent repair loop should
read the diagnostic's file, range, and code; make its separately reviewed
source change; and rerun validation to confirm the corrected source.

```sh
pnpm exec cssx validate --json src/components
# Have the agent review and fix the reported candidate in the named file.
pnpm exec cssx validate --json src/components
```

`cssx format` reuses the formatter and defaults to `--check`; pass `--write` to
explicitly edit source. `cssx migrate` reuses the migrator and defaults to a
dry-run; pass its explicit `--write` flag to apply a migration. The standalone
`cssx-format` and `cssx-migrate` commands remain available.

Use `--check` in CI. The command accepts file paths, directories, and glob
patterns, and defaults to the current directory. It writes by default. Add
`.cssxformatignore` at the project root to list ignored glob patterns, one per
line; blank lines and `#` comments are ignored. Pass `--ignore-path <file>` to
use a different ignore file. Framework output and caches, including
`node_modules`, `dist`, `build`, `.next`, `.open-next`, `.nuxt`, `.svelte-kit`,
`.astro`, `.vite`, `.turbo`, `.vercel`, and `.cache`, are ignored by default.

## What it formats

The formatter follows named imports and aliases for `sx`, `create`, and
`props` from `@cssxio/cssx`, plus namespace imports such as
`import * as cssx from '@cssxio/cssx'`. It respects local shadowing. It formats
static string literals in `sx` and `props` arguments, nested arrays and
condition branches, and inline `create` map values. It leaves shared constants
and interpolated template literals unchanged.

Utilities are ordered by semantic category:

1. Layout and positioning
2. Flex, grid, and alignment
3. Sizing
4. Spacing
5. Typography
6. Borders and radii
7. Backgrounds
8. Effects
9. Transforms and motion
10. Interaction and accessibility

Base utilities come before responsive and state variants. The compiler's
variant ordering is used for each candidate. Utilities that can write
overlapping properties retain their relative source order, so `p-4 px-2` and
`p-4 p-2` keep their CSSX semantics. Duplicates are preserved. Unknown or
ambiguous utilities divide the list into independent sorting groups.

Whitespace between utility tokens is normalized to one space. The CSSX-aware
tokenizer keeps whitespace inside arbitrary values and quoted strings, as in
`content-['hello  world']` and `bg-[url('a  b.png')]`.

```tsx
<section className={sx('w-full max-w-sm rounded-xl   bg-white p-7')} />
```

becomes:

```tsx
<section className={sx('w-full max-w-sm p-7 rounded-xl bg-white')} />
```

When `@cssxio/compiler-native` is installed with a supported platform binary,
the formatter uses it to parse source and find CSSX call literals without
building a JavaScript AST object for every file. If the native package or a
matching binary is unavailable, the formatter falls back to Oxc's JavaScript
parser. Both paths call the same TypeScript utility sorter and metadata.

The formatter uses the same class registry as the compiler. See the main
[CSSX Utility Support reference](https://github.com/liberocks/cssx#utility-support)
for the complete list of supported utility families and exact classes.

## Tailwind migration assistant

The same package includes an optional AST-aware migrator for explicit source
paths. It defaults to a read-only diff; only `--write` changes files. It does
not scan a project unless you explicitly name that directory.

```sh
pnpm exec cssx-migrate --from tailwind --dry-run src/components
pnpm exec cssx-migrate --from tailwind --write src/components/Button.tsx
pnpm exec cssx-migrate --from tailwind --report json src/components
```

The migrator supports static JSX `className` strings, literal branches in
conditionals and arrays, static arguments and object maps from imported
`clsx`/`classnames`, and local CVA recipes with a static base/config that are
used only as JSX `className` values. It converts those values to `sx()` or
`variants()` plus `props()`. CVA recipe definitions are converted only when
their `variants`, `defaultVariants`, and `compoundVariants` data is a static
object; exported recipes and other uses are reported for a manual port.

`data-*`, `aria-*`, test selectors, component props, comments, unrelated
strings, and caller classes remain source text. A literal external class stays
in the string passed to `sx()` and remains a pass-through class. Runtime
templates, unknown helpers (including `cn` wrappers), spread arguments, and
ambiguous values are left unchanged and reported with a line, column, and
follow-up suggestion. The tool does not execute Tailwind plugins, merge
arbitrary classes like `tailwind-merge`, inspect a project globally, or rewrite
component behavior.

The library API is available from `@cssxio/formatter/migrate`:

```ts
import { migrateSource } from '@cssxio/formatter/migrate';

const result = migrateSource(source, { filename: 'src/Button.tsx' });
// result.code is a proposed edit; write it only after an explicit user choice.
// result.diagnostics contains source ranges and manual follow-up guidance.
```

## Performance

Run a cold full-project check with:

```sh
pnpm exec cssx-format --check .
```

The formatter processes files sequentially to keep memory and CPU usage
bounded. With the native analyzer installed, the goal is to keep a cold run on
the reference Overmost workspace (about 674 source files) under one second.
Project size, filesystem speed, and CPU affect the result. Repeated runs can be
measured with `/usr/bin/time -p pnpm exec cssx-format --check .`; this measures
CSSX formatting alone, before Oxfmt or Prettier. On the local macOS arm64
machine, new-process checks measured 0.96 s and 1.21 s with the native analyzer,
versus 9.38 s with the JavaScript parser fallback. Filesystem cache state and
machine load affect these results.

## API

```ts
import { formatSource, formatUtilityList } from '@cssxio/formatter';

formatUtilityList('w-full max-w-sm rounded-xl   bg-white p-7');

formatSource(source, {
  filename: 'src/page.tsx',
  importSource: '@cssxio/cssx',
});
```

`formatSource` returns `{ code, changed, diagnostics }`. Parse errors are
reported without modifying the input source.
