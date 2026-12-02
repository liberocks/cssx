# Effect UI + CSSX

This Vite example uses CSSX with the Effect UI HTML host. CSSX compiles the
utilities in `src/Counter.ts` into `cssx.css`. The counter combines named
styles with `props`, joins a conditional class with `sx`, and passes the
resulting class string to Effect UI's `.class(...)` builder.

CSSX IntelliSense works in the `cssx.create(...)` style map and inside CSSX
calls nested in the Effect UI builder chain. For example,
`h.div.class(cssx.sx('hover:bg-blue-500'))` provides CSSX utility completions
and hover help. See the [IntelliSense guide](../../packages/intellisense/README.md)
for setup and supported contexts.

Effect UI currently ships snapshot builds. This example pins the snapshot
commit it was built against. Run `pnpm install`, then `pnpm dev` or `pnpm build`.

## SSR and prerender integration fixture

The `ssr/` directory is a production integration fixture for the same pinned
Effect UI revision. Its Vite build uses the documented
`@effect/ui/html/HtmlServerVite` plugin and `MarkdownVite` plugin. The server
entry uses `layerHttp`; the browser entry hydrates the server state with
`HtmlHydrate.hydrateEffect`. `pnpm build:ssr` emits separately hosted client
assets and a Node-importable server handler under the ignored `dist/` directory.

The browser test runner starts the handler at `http://127.0.0.1:4321` and the
static HTML, JavaScript and CSS server at `http://127.0.0.1:4322`. The stock
route is server-rendered, the dashboard data appears after browser hydration,
and the Markdown route is prerendered at build time. The build checks the
production server output for CSSX compiler imports and confirms that its CSSX
class names exist in the static stylesheet. This local split-origin fixture
checks the deployment boundary and browser behavior; it is not an AWS or
Lambda deployment test.

Run its focused test with:

```sh
node tests/scripts/run-framework-test.mjs effect-ui-ssr production
```
