# TLA-ts checks

These models use TLA-ts to check selected properties of production JavaScript
and TypeScript functions. They are intentionally small and run in the
`TLA-ts verification` pull request workflow.

The models import the implementation they check. Keep each model aligned with
the intended behavior and add a model when a useful, bounded property can be
expressed. The workflow pins TLA-ts so the same analyzer version runs for every
pull request. Run the same check locally with `pnpm verify:tla`.

TLA-ts is an early research preview and checks a finite model, not every
possible input or every file in this repository. A passing check is evidence
only for the modeled properties and values; it does not replace the normal
tests, typecheck, lint, or CI suites.
