# CSSX Utility Assistant

A small editor extension for static CSSX utility strings. It shows completion
and hover help in `cssx.create`, `sx`, and common `class` and `className`
attributes in supported source files.

Built-in completions are generated from the checked-in compiler utility
corpus. The extension also uses the CSSX compiler package to parse and resolve
an explicitly configured project theme; neither path needs a language server
or network access.

Completions cover the compiler's spacing and scroll-spacing axes, inset and
sizing utilities, grid and flex alignment, sibling spacing, text flow and line
clamping, border radius and corner shapes, SVG, visual effects, animation, and
responsive or state variants. Corner shape completions include the common shape
keywords and the `tl`, `tr`, `bl`, and `br` physical positions; arbitrary
`superellipse()` values remain available through bracket syntax.

Build the extension entry point before launching its Extension Development
Host:

```sh
pnpm --dir packages/intellisense run vscode:prepublish
```

Then open `packages/intellisense` in VS Code and press `F5`. The build bundles
the compiler into `dist/extension.js`, so the published VSIX works when the
release workflow skips dependency installation.

The extension suggests utilities automatically inside multiline
`cssx.create(...)` values, `sx(...)` strings, and `class` or `className`
attributes. Palette colors include completion swatches, source decorations,
and color-picker support. Disable source swatches with
`cssxIntelliSense.colorDecorators`.

Effect UI HTML builder chains are supported when CSSX is used explicitly, for
example `h.div.class(cssx.sx('hover:bg-blue-500'))`. Utility strings inside
`cssx.create(...)` maps also receive completions and hover help. Effect UI's raw
`.class('...')` values are not CSSX utility strings, so use `cssx.sx(...)` for
utilities that should be compiled by CSSX.

## Project themes

Set one theme source per workspace folder to enable the same custom tokens,
static utilities, and custom variants accepted by the compiler. The
`themeFile` setting points at a workspace-relative CSSX theme file and is
reloaded when that file changes:

```json
{
  "cssxIntelliSense.themeFile": "src/theme.css"
}
```

For a small project, put the CSSX theme source directly in the setting instead:

```json
{
  "cssxIntelliSense.theme": "@theme { --color-brand: #123456; }"
}
```

These settings are scoped to each workspace folder, so roots in a multi-root
workspace can define the same utility name differently. Use the same source
or file configured as the bundler's CSSX `theme` or `themeFile`. The settings
are mutually exclusive. The extension reads CSSX theme syntax directly and
does not execute Vite, Next.js, or other JavaScript configuration. It does not
follow CSS `@import`; the compiler rejects that syntax as well. The configured
file itself may contain `@theme`, `@utility`, and `@custom-variant`.

Unknown utilities inside explicit `sx()` calls use compiler validation and
show a warning with a typo quick fix when a close candidate exists. Hover
shows resolved declarations and matching theme token references. Ordinary
external classes and raw class attributes are not treated as compiler-owned
utility calls. The formatter keeps unrecognized project-specific utilities as
sorting boundaries so it cannot reorder them across other classes.

Set `cssxIntelliSense.importSource` when the project imports the CSSX runtime
from a different package specifier. Additional function aliases remain
available through `cssxIntelliSense.classFunctions`.

Arbitrary values can contain literal spaces. For example, use
`grid-cols-[13rem minmax(0,1fr)]` or `w-[calc(100vw - 2rem)]` directly; the
extension keeps each full value together while you type, including before its
closing bracket or quote is complete.

Regenerate and check the catalog from the repository root with
`pnpm generate:intellisense-catalog` and
`node scripts/generate-intellisense-catalog.mjs --check`.

Run `pnpm benchmark:intellisense` for the synthetic 1,200-call editor latency
fixture. The script writes a local JSON report under `docs/roadmap/`, which is
ignored and kept on this computer.
