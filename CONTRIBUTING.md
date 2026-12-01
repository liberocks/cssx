# Contributing To CSSX

Thanks for contributing. Start a discussion or issue before substantial work so
the intended behavior and test coverage are clear.

## Development

Use Node 22 and the package-manager version declared in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm test:coverage
pnpm test:package-contract
pnpm typecheck
pnpm test:visual
pnpm benchmark
```

Coverage must remain at 100% for statements, branches, functions, and lines in
every covered source file. Add or update tests with every behavior change; do
not lower coverage thresholds or exclude production code to make a check pass.

Run `pnpm test:release` for the non-visual release gate. Run `pnpm test:visual`
when changing rendered output, compiler output, or framework integration.

## Branches and stacked review

Create a dedicated branch for each task or implementation. Keep a small change
on one branch. Split a large change into focused, buildable layers with `gh
stack`, and inspect the order with `gh stack view --short`:

```sh
gh stack add CSSX-123
gh stack add CSSX-123-02
gh stack view --short
```

Keep each layer small enough to review on its own. Do not merge or publish a
stack until its human review is complete. Local task notes under `/tasks` and
roadmap tracking under `/docs` are ignored and must not be staged or committed.

Update `CHANGELOG.md` for user-visible behavior, package API, integration, or
artifact changes. Update `COMPATIBILITY.md` when support coverage, platform
limits, or a versioned artifact contract changes. Follow `UPSTREAM.md` when a
change touches a pinned compatibility reference.

## Pull Requests

Create a focused branch and open a PR to `main`; never push directly to `main`.
Keep commits small and logically scoped. Describe the user-visible change,
testing performed, and any benchmark impact in the PR.

All required CI checks must pass before merge. Do not commit generated build
output, local coverage data, or updated visual snapshots unless the rendered
output intentionally changed and the review explains why.

## Releases

Do not manually change versions for publication. Maintainers release `main`
through the manual **Release packages** workflow. See [RELEASE.md](RELEASE.md) for
package selection, compatibility checks, and trusted publication. Read
[COMPATIBILITY.md](COMPATIBILITY.md) before changing package exports, compiled
artifact formats, or platform support.
