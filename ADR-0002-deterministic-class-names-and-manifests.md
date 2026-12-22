# ADR-0002: Deterministic class names and persisted manifests

- Status: accepted
- Date: 2026-12-01
- Task: CSSX-004

## Context

CSSX can transform server and browser bundles in separate processes. If both builds emit different class names for the same styles, server-rendered markup can hydrate with classes that the browser stylesheet does not define. A deployment can also leave cached HTML referencing an older stylesheet after a newer build has shipped.

CSSX supports two allocation needs: deterministic names for independent builds, and persisted serial assignments shared by compiler workers. They have different compatibility requirements and must remain explicit.

## Decision

1. A class identity is derived from the compiler ABI, resolved theme signature, utility scope and emitted declaration payload. It excludes absolute working-directory paths and module traversal order.
2. `naming: 'hash'` uses the deterministic random allocator. Independent builds with the same compiler ABI, theme, naming options and style inputs produce equivalent class mappings and CSS bytes. A semantic style or theme change updates the affected identity and generated CSS.
3. `coordination: 'manifest'` persists assignments for serial naming. The manifest is coordination state for compiler processes and is not a substitute for deterministic hash naming between independent clean builds.
4. Manifest version 2 records normalized options and the compiler ABI. A valid version 1 manifest is migrated by preserving assignments and writing version 2 after a successful operation. A malformed manifest, unsupported version, incompatible version 2 ABI or changed naming options fails with an error before a transform runs. CSSX never silently starts an empty allocator when an existing manifest is invalid.
5. Shortened hash names are collision-checked. CSSX probes alternate fragments to preserve uniqueness; for intentionally shortened hashes, allocation order determines which colliding identity receives the first fragment. Full hash length remains the default and is the mode covered by cross-build traversal determinism.
6. The `[hash]` CSS asset template is based on emitted CSS content. Deployments that keep old HTML alive must also retain the matching immutable CSS assets for the same lifetime.

In web development, the compiler emits authored utility names and escapes them
for CSS selectors. Utilities containing literal whitespace use a deterministic
alias. A change to the rendered class list requires an updated application
module. The persisted production allocator remains independent of this path.

## Compatibility and migration

| Stored manifest                                                                          | Current behavior                                                                    |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Missing                                                                                  | Start a new allocator using the configured options.                                 |
| Version 1 with valid structure and matching options                                      | Preserve assignments, run the transform, then atomically replace it with version 2. |
| Version 2 with current compiler ABI and matching options                                 | Restore assignments and continue.                                                   |
| Unknown version, invalid structure, changed options, or different version 2 compiler ABI | Stop with a diagnostic; do not overwrite the file.                                  |

Reset a manifest only as an intentional coordinated rebuild. Rebuild all server and client artifacts that rely on serial assignments together. For independent server/client builds, use hash naming and identical compiler/theme/style inputs instead of relying on two fresh serial allocators.

## Consequences

- Hash naming provides path- and traversal-independent output for independent clean builds, subject to matching compiler and theme inputs.
- Serial naming remains compact and stable across builds when every compiler process shares one manifest path.
- A version 1 migration preserves mappings, while recording the ABI in later writes makes future compatibility failures diagnosable.
- Runtime asset retention remains the deployment system's responsibility. CSSX only emits the content-addressed asset name.
- Deliberately shortened names trade some order independence under a forced collision for smaller selectors while preserving unique assignments.
