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
