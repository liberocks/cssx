# Upstream references and synchronization

CSSX is independently implemented under the root MIT license. Upstream
projects and registries are used as pinned compatibility references; they are
not copied into CSSX's runtime or evaluated during a production build.

## Pinned references

| Reference                      | Current pin                                                                                         | Use in this repository                                                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tailwind CSS                   | `tailwindcss@4.3.3`, commit `c2b24dd15fed1c59dd521bd86082f520c9f5ad0d` in `experiments/tailwindcss` | Development-only candidate, theme, and browser parity oracle. Generated snapshots live in the compiler fixture. Tailwind is not a CSSX production dependency.                                    |
| shadcn/ui                      | `new-york` registry, commit `3ba91b1cc83e1bbe4ab35a422ff2a694849c5048`                              | Normalized utility inventory and adaptation notes in `tests/conformance/shadcn-reference.ts`; tests do not fetch mutable registry URLs at runtime. The Vite Button is independently implemented. |
| Historical compiler references | Revisions and licenses in `packages/compiler/THIRD_PARTY_NOTICES.md`                                | Historical compatibility research only. The notices state that no active CSSX source imports these snapshots.                                                                                    |

## Updating a reference

1. Identify the exact repository, commit or release, source paths, and registry
   variant. Do not rely on a moving branch or mutable endpoint as test input.
2. Read the license at that exact revision and check whether the proposed use
   is source code, a generated artifact, a normalized test fixture, or a
   behavioral reference. Do not infer a license from the repository name.
3. Prefer a small independently authored fixture or generated conformance
   snapshot. Do not import upstream implementation code into production
   packages or replace CSSX APIs with upstream dependencies to make a parity
   test pass.
4. Record the source URL, revision, version, license, date captured, and any
   transformations in the relevant fixture metadata or
   `packages/compiler/THIRD_PARTY_NOTICES.md`. Preserve upstream notices when
   source or substantial copied text must be redistributed.
5. Update conformance checks, expected adaptations, documentation, and the
   changelog in the same change. Tests must use checked-in pins and remain
   deterministic without network access.
6. Review package contents and the release planner before adding any runtime
   dependency or distributable file. Keep conformance-only references out of
   published packages unless the release plan and license review explicitly
   allow them.

## Distribution decisions

Package names, directories, and registries are listed in
[COMPATIBILITY.md](COMPATIBILITY.md) and implemented by
`scripts/release-plan.mjs`. Preserve third-party notices in distributed
packages. Do not publish a new package, rename an existing package, change its
registry, or add upstream implementation code to a package without explicit
maintainer approval. Update `RELEASE.md`, `COMPATIBILITY.md`, the release
planner, workflow inputs, and package tests together when an approved decision
changes distribution.
