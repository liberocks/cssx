# CSSX examples

Each folder is a small app that links the local CSSX workspace packages. For the
React + Vite starter, run these commands from the repository root after Node.js
22 and pnpm 12 are installed:

```sh
pnpm install --frozen-lockfile
pnpm build:packages
pnpm --dir examples/vite install --frozen-lockfile
pnpm --dir examples/vite dev
```

The Vite starter is also a small design-system monorepo: its `packages/ui`
workspace contains an accessible Button built with CSSX's explicit `sx` API.
Run `pnpm --dir examples/vite build` for a production bundle or
`pnpm --dir examples/vite preview` to serve that bundle locally. The CI Vite
development and production jobs exercise this starter, and the `hybrid`
production fixture verifies the deployment guide's CSR, SSR, and SSG examples.
See the [Vite starter guide](vite/README.md) and the
[Vite deployment guide](../packages/docs/src/docs/en/getting-started/vite-chunk-css.astro).

| Example        | Integration                                 | Output                     |
| -------------- | ------------------------------------------- | -------------------------- |
| `astro`        | Vite                                        | `/assets/cssx.css`         |
| `electron`     | Vite renderer                               | `./cssx.css`               |
| `effect-ui`    | Effect UI HTML host with Vite               | `/cssx.css`                |
| `expo`         | Native Babel transform                      | React Native style objects |
| `gatsby`       | webpack                                     | `/cssx.css`                |
| `next`         | webpack                                     | `/_next/static/cssx.css`   |
| `react`        | webpack through a Create React App override | `/cssx.css`                |
| `react-native` | Native Babel transform                      | React Native style objects |
| `remix`        | Vite                                        | `/cssx.css`                |
| `solid`        | Vite                                        | `/cssx.css`                |
| `vue`          | Vite + Vue SFC                              | `/cssx.css`                |
| `vite`         | Vite + React design-system workspace        | `/cssx.css`                |

The Gatsby, Create React App, and Next.js examples use webpack integration and
explain their framework-specific setup in a local README.
