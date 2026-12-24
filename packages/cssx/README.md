# @cssxio/cssx

The CSSX runtime exports `create`, `props`, `sx`, and `variants`. Its public
types include `CompiledStyle`, `CompiledUtility`, `StyleInput`, `StyleMap`,
`SxInput`, and the `Variant*` types used by `variants`.

```ts
import * as cssx from '@cssxio/cssx';

const styles = cssx.create({ card: 'p-5 rounded bg-white' });
const props = cssx.props(styles.card, isDisabled && 'is-disabled');
```

`props` accepts `StyleInput`, `sx` accepts `SxInput`, and `variants` accepts a
`VariantRecipeDefinition` and infers the selection props and output. Those
types are available from the `@cssxio/cssx` package root.

`create` is a build-time marker. It always throws at runtime. Configure a CSSX compiler plugin before you use it.

`props(...inputs)` accepts compiled styles, strings, `false`, `null`, `undefined`, and nested arrays. It applies compiled styles from left to right. CSSX keeps strings as written and does not read or merge their classes. It returns `{ className: string }`.

CSSX can replace fully static `props` calls with a `{ className }` object. Dynamic inputs use the small runtime merge.

Effect UI's HTML host accepts CSSX output through its `.class(...)` builder.
See the [Effect UI example](../../examples/effect-ui) for a Vite app with
extracted CSS and a conditional style.

See the [workspace README](../../README.md) for supported utilities, variants, setup, exclusions, and migration guidance.
