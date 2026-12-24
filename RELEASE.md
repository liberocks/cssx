## Required Verification

The `format`, `lint`, `coverage`, and `verify` checks run `pnpm format:check`, `pnpm lint`, `pnpm test:coverage`, `pnpm test:release`, and `pnpm benchmark` from the workspace root. They are required for every PR targeting `main`.

## Production readiness

A passing build-size or compiler microbenchmark is not enough to call a change
production-ready. Before making that claim, use evidence from the exact release
candidate commit and verify all of the following:

1. The protected-branch checks (`format`, `lint`, `coverage`, and `verify`) pass
   on the candidate commit. `verify` runs the release checks, browser
   conformance, development scan/HMR benchmark, native compiler build, and full
   benchmark suite. The framework, package-manager, Electron, React Native, and
   platform jobs in `.github/workflows/ci.yml` must also pass for the candidate.
2. Browser parity/correctness passes before accepting any performance result.
   For release evidence, include the pinned shadcn CSSX/Tailwind conformance
   fixture and the production hybrid fixture when those integrations are
   affected. The hybrid fixture checks SSR/SSG output, no-JavaScript styling,
   hydration, navigation, and route CSS links.
3. Performance reports identify their source revision, lockfile hash, package
   and browser versions, operating system, CPU model/count, Node, pnpm, and
   workload. Compare reports only within the same suite and workload on the
   same profile. For a release decision, collect at least two independent
   reports at the baseline revision and two at the candidate revision; each
   group must contain unique run IDs from one source commit. The comparator
   pools raw samples and uses the pooled baseline p95 plus three measured
   median absolute deviations as its timing budget. Keep all candidate and
   baseline reports and comparator output with the local task evidence.
4. Review route payload, raw/gzip/Brotli assets, memory, browser behavior, and
   known limitations along with timing. A synthetic 400-module project scan,
   component corpus, or initial-route build does not establish application
   behavior for every customer workload.
5. Describe Playwright, build, and HMR numbers as laboratory measurements.
   Only claim real-user INP or another field metric when production telemetry
   with a stated population and collection window supports the claim. This
   repository currently has no RUM collector or e-commerce performance fixture.
6. Review the release documentation and consumer contract. Update
   `CHANGELOG.md`, and check that `COMPATIBILITY.md` agrees with the release
   planner, lockfiles, workflow matrix, and package exports. Run
   `pnpm test:package-contract`, `pnpm test:migration`, editor/CLI fixtures,
   and framework/browser checks for every affected surface. For manifest
   changes, verify `.cssx/classnames.json`, Vite `cssx-chunks.json`, and
   published package-style manifests with both current and migration fixtures.
   Keep the shadcn source revision, upstream notices, and any adaptation limits
   current under `UPSTREAM.md`.

The current CI compatibility matrix uses Node `22.23.4` and pnpm `12.30.1` for
the main workflow. Cross-platform checks run sequentially in one job on each of
Ubuntu, macOS 15 ARM64, and Windows. They cover Rust, the native formatter,
Astro, Gatsby, Next.js, React, Vite, Remix, Solid, Effect UI, npm, pnpm, Yarn,
Bun, Electron, and React Native. Expo runs on Ubuntu. The protected format,
lint, coverage, and verify status names forward the result of the bundled
platform job. These are CI-tested combinations, not a promise that every
integration is supported on every possible version or runtime.
Consult each example's lockfile and workflow before changing a dependency
version, and update the documented matrix when CI coverage changes.

## 0.2 ABI Migration

The 0.2 compiler and runtime must be upgraded together. Compiled styles now use
the `$$css: 2` composite-class ABI. The compiler package renamed the old packed
record APIs to `compileStyleRecords`, `compileStyleRecordMaps`,
`composeCompiledStyles`, and `mergeCompiledStyles`; their corresponding public
types now use `CompiledStyle` and `CompiledUtility` names.

## Branch Policy

`main` is the protected, production-ready trunk. All human-authored changes
enter it through a focused feature PR; direct pushes are blocked. Require the
`format`, `lint`, `coverage`, and `verify` checks, and allow squash merges.
Only the release App may bypass the branch rules, and only when merging the
release workflow's deterministic version-bump PR. It cannot push directly to
`main`.

Every internal feature PR receives a separately named Cloudflare Worker preview
for the documentation site. The deployment URL appears in the workflow summary
and GitHub Deployments view. Pull requests from forks still receive CI, but do
not receive a preview because repository secrets are intentionally unavailable
to them. Closing an internal PR deletes its dedicated preview Worker.

The deployment workflow requires `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` repository secrets. The token needs permission to edit
Workers in the account. `main` deploys the configured `cssx-docs` Worker;
previews use `cssx-docs-pr-<PR number>` and therefore cannot overwrite
production.

### One-time migration

1. Stop merging feature PRs into `next`.
2. Create an annotated baseline checkpoint at the current `main` commit, after
   confirming that its package versions match npm:

   ```sh
   git fetch origin
   git tag --annotate release-baseline origin/main --message 'Release baseline'
   git push origin release-baseline
   ```

3. Merge the existing `next` work to `main` through one final reviewed PR.
4. Update branch protection so feature PRs target `main`, then delete `next`
   after that PR has merged and no open PR still targets it.

## Publication

Configure npm trusted publishing for every public package using repository
`liberocks/cssx` and workflow file `release-packages.yml`; do not configure an npm
environment. The release job uses Node 24, which provides the npm CLI version
required for OIDC trusted publishing; it does not read an npm token.

First run **Prepare package versions** from `main` and choose the desired
`patch`, `minor`, or `major` bump. The workflow detects every changed public
package, adds dependents whose internal dependency range must change, and
opens one version-bump PR for the whole release. Merge that PR after its
required checks pass. Then run **Release packages** from `main` and leave
**package** set to `auto`; that workflow publishes the versions already
prepared on `main`. Select one package explicitly only when releasing it alone
or retrying an interrupted release. The npm packages are `@cssxio/compiler`,
`@cssxio/formatter`, `@cssxio/compiler-native`, `@cssxio/babel-plugin`,
`@cssxio/cssx`, `@cssxio/html`, `@cssxio/react-native`, and `@cssxio/unplugin`.
`@cssxio/compiler-native` is an optional, platform-specific analyzer package.
`cssx-intellisense` is published separately to the VS Code Marketplace and
must not be sent to npm. The docs site and example workspaces are private. See
[COMPATIBILITY.md](COMPATIBILITY.md) for the complete destination table.

The preparation workflow opens one deterministic version-bump PR for the
selected package set. After it merges, the release workflow verifies that
commit, builds and publishes every selected package with provenance, and
creates annotated tags such as `@cssxio/compiler@0.2.1`.

If registry publication fails after the version bump has merged, correct the
trusted publisher configuration and rerun **Release packages** for that same
explicitly selected package. This validates `main` and publishes its current
version only if the selected registry does not already contain it and its tag
does not exist. It does not create another bump PR.
If publication succeeded but tagging or
the GitHub Release failed, the same retry instead skips republishing and
finishes the missing tag and release. It also safely skips a tag or GitHub
Release that already exists.

Release notes include the first-parent commits merged since the previous tag
for that package. A package's first automated release uses `release-baseline`
when that tag is available.
