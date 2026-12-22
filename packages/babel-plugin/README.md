# @cssxio/babel-plugin

This plugin compiles CSSX calls imported from `@cssxio/cssx`. That is the default `importSource`.

```js
// babel.config.js
export default {
  plugins: ['@cssxio/babel-plugin'],
};
```

It supports namespace, default, and named `create`, `props`, and `sx` imports. Named imports are called directly. Namespace and default imports must use dot notation, such as `cssx.create(...)`; computed API calls such as `cssx['create'](...)` are rejected.

`create` must be declared at module scope. It needs one plain object with non-computed keys. Values must be string literals or unchanged local constants initialized with string literals. Spreads, changed values, and other dynamic values produce an error at the source location.

The plugin replaces `create` with compiled styles. It folds a `props` call only when every input is a local compiled style, a nested array of supported inputs, `false`, or `null`. Static props folding does not accept `undefined`. Other `props` calls stay at runtime.

The plugin also compiles static strings in `sx` calls. It supports static strings, `false`, `null`, nested arrays without spreads, logical-and expressions, and conditional expressions. Unsupported nested input leaves the `sx` call at runtime.

The plugin removes unused CSSX imports. It writes CSS data to Babel file metadata as `cssx`. `cssx.candidates` maps each reachable source candidate to its atomic class, `cssx.composites` maps each emitted composite class to its winning atomic classes, and `cssx.atomicClasses` identifies atoms still needed for dynamic runtime composition. `cssx.origins` stores the first source location for each reachable candidate. Origin lines and columns are zero-based. A direct style-key reference keeps that key's candidates; dynamic or non-member style use keeps every candidate from that style map.

Use `importSource` to target a custom runtime re-export:

```js
export default {
  plugins: [['@cssxio/babel-plugin', { importSource: '@app/cssx' }]],
};
```

The plugin accepts an optional `theme` string containing CSS text with CSSX `@theme` input. Use `themeFile` in the CSSX adapter when the build tool should read theme CSS text from a file.

`stableClassNames: true` is a legacy compatibility mode. It selects source-addressed composite names such as `d…`, so it overrides the expected serial composite output; atomic names still follow `className`. The names use the source file and call site and must be configured consistently across a build. New bundler integrations should select naming format and compiler coordination independently.

Babel's development environment emits authored utility names such as
`p-4 hover:bg-blue-600`. Set `mode: 'development'` or `mode: 'production'`
in the plugin options to override Babel's environment. A stylesheet consumer
can pass development candidate names to `compileSourceUtilities()`, supplying
the metadata value as an alias for a utility containing literal whitespace.

Production CSSX class names include a fresh build scope. Use the same `buildId`
for every process that produces matching markup and CSS, or set the
`CSSX_BUILD_ID` environment variable in those processes. CSSX creates a random
identifier when neither setting is provided.
