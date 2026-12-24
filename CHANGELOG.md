# Changelog

User-visible changes are listed here before their release. This file has no
backfilled history; use the package tags and GitHub Releases for earlier
published commits.

## Unreleased

### Changed

- Static theme output now omits variables unused by compiled CSS while retaining
  any variables referenced by the values of used tokens.
- Randomized production class names now use four characters: one letter
  or underscore followed by three letters, digits, hyphens, or underscores.
  Existing five-character build sessions must be recreated with a fresh
  discovery run.
- Production CSSX class names now include a fresh build scope across naming
  strategies. Set `buildId` or `CSSX_BUILD_ID` to share the scope across
  independently run server, browser, and prerender builds.
- CSSX development builds render source utility names in HTML. Changes to the
  rendered class list use framework HMR or a browser refresh after a static
  watch build. Existing production naming options still apply in production.

### Fixed

- `cssx-build run` now keeps its temporary compact class-name map until the
  emitted build command finishes.
- Nested `cssx-build run` commands now reuse the active compact class-name
  session, so build orchestrators can safely invoke wrapped package builds.

### Added

- Added the `cssx-build` command for two-pass production builds with randomized
  four-character CSSX class names and a collision-checked map shared by build
  workers.
- Added a React + Vite design-system starter with an independently implemented
  shadcn-compatible Button and browser coverage in development and production.
- Added a CI production run for the Vite hybrid rendering fixture that backs
  the CSR, SSR, and SSG deployment guide.
- Documented compatibility, package distribution, versioning, and upstream
  reference policies.
- Added direct CSSX/Tailwind comparison and troubleshooting guides, plus a
  repository AGENTS.md for implementation agents.

## Changelog policy

- Add an entry in the same change that alters user-visible behavior, public
  APIs, supported integrations, generated artifacts, or migration workflows.
- Use `Added`, `Changed`, `Fixed`, `Deprecated`, `Removed`, and `Security`
  headings only when they have entries. State the affected package and include
  a migration note for breaking behavior.
- Keep unreleased entries under `Unreleased`; move them into a version heading
  when that version is prepared. Do not invent older entries from memory.
- The release workflow also generates GitHub Release notes from commits. Those
  generated notes do not replace this curated file.

See [COMPATIBILITY.md](COMPATIBILITY.md) for the pre-1.0 versioning contract
and [RELEASE.md](RELEASE.md) for release checks and publication steps.
