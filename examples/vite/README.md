# React + Vite + CSSX starter

This runnable example demonstrates CSSX's explicit APIs inside a small design
system workspace. The root Vite app imports `Button` from `packages/ui`; that
component declares its static utility branches through explicit `sx()` calls,
so CSSX can extract every intent and size used at runtime.

## Requirements

- Node.js 22 or newer.
- pnpm 12.30.1 or newer.
- Run the commands below from the repository root unless a command says
  otherwise.

## Install and run development mode

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm --dir examples/vite install --frozen-lockfile
pnpm --dir examples/vite dev
```

Open the local URL printed by Vite. Edit `examples/vite/src/App.tsx` or
`examples/vite/packages/ui/src/button.tsx` to see CSSX and Vite hot updates.
The UI package is a workspace package, so its source stays readable and is
scanned alongside the app source.

## Build and preview production output

```sh
pnpm --dir examples/vite build
pnpm --dir examples/vite preview
```

The starter is a client rendered React app. For a server rendered or
statically generated deployment, follow the
[Vite deployment guide](../../packages/docs/src/docs/en/getting-started/vite-chunk-css.astro).
That guide's production fixture is built in CI with:

```sh
node tests/scripts/run-framework-test.mjs hybrid production
```

The Vite browser job also verifies the shadcn-compatible Button in both
development and production. The broader shadcn migration conformance test runs
from `pnpm --dir tests test:conformance`.

## Component contract

`packages/ui/src/button.tsx` is an independently implemented, shadcn-compatible
example, not copied shadcn source. It provides `primary`, `secondary`,
`destructive`, `outline`, and `ghost` intents plus `default`, `sm`, `lg`, and
`icon` sizes. The CSS theme tokens live in `vite.config.ts`. Keep utility names
as static strings inside the `sx()` calls so CSSX can extract every intent and
size. For runtime conditions, compose already known utilities with `sx()`.

When changing the Button styles, update the browser assertion and run the Vite
checks in both modes so the extracted stylesheet, colors, size, accessibility
role, and interactive state stay covered.
