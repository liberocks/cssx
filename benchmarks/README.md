# CSSX benchmarks

These are deterministic local regression benchmarks, not a universal framework
ranking. They use a canonical component corpus with explicit physical padding,
colors, font size, and line height. Every runner validates that final CSS
contains every component width and the shared canonical declarations.

Every benchmark command runs `pnpm test:benchmark-parity` before collecting
timing or bundle-size measurements. The Chromium smoke test builds the small
CSSX and Tailwind fixtures, then compares their computed styles in Chromium,
including the hover state. Install the browser once with
`pnpm --dir tests exec playwright install chromium`. A parity failure stops the
benchmark before any measurement is accepted.

Each completed benchmark command prints a human-readable table and writes a
machine-readable JSON report under `/docs/roadmap/benchmark-results-<run-id>.json`.
The report contains every measured sample, median and p95, raw/gzip/Brotli byte
counts, peak runner memory, the source commit, lockfile hash, package versions,
Node/pnpm versions, platform and exact Chromium version. Raw JavaScript, CSS,
and initial-route HTML/CSS/JS assets are retained under
`/docs/roadmap/benchmark-artifacts/<run-id>/`. The root `/docs/` path is
gitignored, so these reports and artifacts stay local; CI uploads its run as an
artifact for review.

| Variant | Components | Declarations |
| ------- | ---------: | -----------: |
| Small   |        100 |        1,620 |
| Medium  |        500 |        8,100 |
| Large   |      1,000 |       16,200 |

Run every canonical and Vite application suite:

```sh
pnpm --dir benchmarks benchmark
```

Run one scale:

```sh
pnpm --dir benchmarks benchmark:medium
```

## Suites

### Final bundled output

This compares CSSX, Tailwind, styled-components, and StyleX as final build artifacts. Each
implementation receives the same component corpus and keeps style definitions
internal. JavaScript and CSS are minified before each implementation's final
artifacts are measured separately.
CSSX uses its default serial names and automatic reusability planning. StyleX
rules are converted to final CSS with `processStylexRules`; intermediate
metadata is never counted. Tailwind receives the same component utility
occurrences as its generated consumer JavaScript and imports its utilities
layer without preflight or base CSS. The canonical corpus includes a bracketed
box-shadow value with whitespace; CSSX receives literal spaces and Tailwind
receives the equivalent underscore aliases.
styled-components uses its standard runtime-tagged component definitions, so
its rules are included in the JavaScript artifact rather than a separately
extracted CSS artifact.

Reported output consists of separate JavaScript and CSS artifacts. Gzip and
Brotli sizes are calculated for each asset separately, then added, matching
normal delivery rather than compressing JavaScript and CSS together.

The benchmark uses gzip level 6 and Brotli quality 6 explicitly so size
measurements are reproducible. It samples runner RSS and heap during each
measured process and reports the largest sampled values.

### Pre-extracted utility candidate compilation

The individual CSSX utility runner remains available for compiler profiling.
It compares CSSX and Tailwind only after candidate extraction. Both receive
equivalent deduplicated candidate lists and report final CSS only. The whitespace
value uses literal spaces in CSSX and underscore aliases in Tailwind. Tailwind
imports its utilities layer without preflight or base CSS, so resets are not
charged to only one implementation.

`benchmark:cssx-utilities` and `benchmark:tailwind-utilities` measure this same
CSS-only stage. Both use the small, medium, or large canonical workload and
report 15 timed samples after a validated warmup. For example:

```sh
pnpm --dir benchmarks benchmark:cssx-utilities small --json
pnpm --dir benchmarks benchmark:tailwind-utilities small --json
```

The Rust-backed development source scan is measured separately by
`pnpm benchmark:dev-hmr`. It uses 400 source modules and a large generated
`.open-next` bundle, reports the initial scan and 30 warm edits, and excludes
save-to-visible browser timing. Set `CSSX_DISABLE_NATIVE_COMPILER=1` to measure
the Babel fallback in a separate process. The browser HMR gate remains
`pnpm test:hmr`.

On the reference ARM64 development machine with Node 24.22.1, the pre-extracted
CSS-only utility medians were:

| Variant |     CSSX | Tailwind | CSSX CSS bytes | Tailwind CSS bytes |
| ------- | -------: | -------: | -------------: | -----------------: |
| Small   | 0.527 ms | 1.062 ms |          2,709 |              5,860 |
| Medium  | 1.363 ms | 1.811 ms |          9,909 |             21,060 |
| Large   | 2.702 ms | 3.846 ms |         19,069 |             40,380 |

These pre-extracted candidate measurements use CSSX's current TypeScript
compiler; they do not measure the Rust analyzer. The separate full small
final-bundle measurement was 9.819 ms for CSSX and 3.180 ms for Tailwind. The
full-app production comparison below includes a Rust native transform row and
a Babel fallback row; it has a different workload and should not be compared
directly with these compiler-only results. These local measurements do not
replace the browser save-to-visible gate.

## Measurement protocol

- The suite rebuilds CSSX compiler and Babel artifacts once, then every runner
  verifies that compiler artifacts match their source hashes before it starts.
- Every runner performs one untimed validation warmup and 15 timed samples.
- Six isolated child-process trials are collected per framework and scale.
- Runner order rotates across trials.
- Every timed output must equal the warmup output and every process trial must
  produce identical artifact byte counts.
- The table reports the median and p95 of all 90 timed samples per runner.

Individual runners default to `large`:

```sh
pnpm --dir benchmarks benchmark:cssx
pnpm --dir benchmarks benchmark:stylex
pnpm --dir benchmarks benchmark:styled-components
pnpm --dir benchmarks benchmark:cssx-utilities
pnpm --dir benchmarks benchmark:tailwind
```

### Vite application output

`benchmark:vite` builds six projects from the same 2,000-style, 200,000-element
corpus: native CSSX, CSSX's Babel fallback, Tailwind, styled-components, StyleX,
and Effect UI. It performs one untimed warm build followed by 20 measured builds
per project; p95 is computed from all 20 raw samples. The measurement count is
stored in the workload metadata, so the report comparator rejects reports that
use a different sampling protocol. The Effect UI project uses CSSX in its HTML
host and includes the host runtime in its build output. To make the CSSX native
row use Rust, build the addon and set `CSSX_NATIVE_COMPILER_PATH` to its platform
binary before running the suite.

An earlier five-sample report from the reference macOS arm64 machine measured
231 ms for native CSSX, 800 ms for the Babel fallback, and 247 ms for Tailwind.
Native CSSX was about 3.5 times faster than its fallback and 6.5% faster than
Tailwind in that run. Native CSSX delivered 98,652 B gzip across initial-route
assets; Tailwind delivered 107,334 B. These are historical local fixture
results, not a general framework ranking or the current 20-sample protocol.

```sh
pnpm --dir benchmarks benchmark:vite
```

The report measures the initial `index.html` and all JavaScript and CSS
reachable from that entry. It reports raw, gzip, and Brotli sizes for HTML,
JavaScript, CSS, and their combined route payload. Each asset is compressed
independently. Source maps, manifests, and non-initial assets are excluded from
the route payload. It also reports peak parent heap/RSS and sampled process-tree
RSS for each project while the isolated Vite CLI builds run. The Tailwind uses
its official full import, including preflight. The fixture stays within the
utility subset shared by the styling integrations; Effect UI renders those CSSX
utilities through its HTML host.

The CSS size check compares gzip output. Production class build scopes add
repeated bytes to raw selectors, while gzip compresses the shared build ID; raw
and Brotli sizes remain in the report.

## Real-world scenario coverage and limits

The repository has several complementary fixtures. They answer different
questions and must not be combined into one performance claim:

| Scenario                                | Command and fixture                                                                                                                          | Evidence produced                                                                                                                                                                                                                                                                      | Scope limit                                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard-style component compatibility | `pnpm --dir tests test:conformance`; pinned shadcn New York reference in `tests/conformance/shadcn-reference.ts` and `shadcn-compat.spec.ts` | Paired CSSX/Tailwind computed styles for 15 UI nodes, light/dark screenshots, responsive sizing, RTL, states, and accessibility markers. Registry source and package versions are pinned in the fixture.                                                                               | This is a representative dashboard-like component page, not a complete shadcn product or a benchmark of dashboard data loading.                                      |
| Documentation and blog routes           | `pnpm --dir packages/docs build`; production routes in `examples/vite/hybrid`                                                                | The docs package build validates its generated documentation site. The hybrid fixture includes a prerendered Markdown market-notes article with a separate static origin.                                                                                                              | Docs build success is not an interaction or route-transfer benchmark. The Markdown page is one article fixture, not a full CMS/blog workload.                        |
| Hybrid market terminal                  | `node tests/scripts/run-framework-test.mjs hybrid production`                                                                                | Production SSR stock route, browser-rendered dashboard, prerendered article, separate asset origin, no-JavaScript rendering, hydration, first paint, navigation, route stylesheets, and lazy assets are checked in Chromium. The route manifest also records route CSS transfer sizes. | Controlled Chromium fixture data; it does not model a live exchange feed, production traffic, or user-device network distribution.                                   |
| Large project scan and HMR              | `pnpm benchmark:dev-hmr` and `pnpm test:hmr`                                                                                                 | The scan benchmark uses 400 source modules plus a generated `.open-next` bundle and 30 warm edits. The HMR browser test checks edits appear while preserving browser state and reports lab timing.                                                                                     | Synthetic monorepo-like project, not a measured customer monorepo. Scan duration is not save-to-visible latency; use the HMR browser test for that separate measure. |
| Final app bundles                       | `pnpm benchmark`                                                                                                                             | 100/500/1,000-component canonical final bundles plus the six-framework Vite app with 2,000 styles and 200,000 rendered elements; includes raw/gzip/Brotli initial-route payload and sampled process-tree memory.                                                                       | Synthetic corpus and build-process metrics. They do not prove interaction quality, hydration correctness, or production readiness on their own.                      |
| Native platform integration             | `pnpm --dir examples/expo test` and CI platform jobs                                                                                         | Expo Android/iOS exports and React Native style contracts; React Native and Electron package examples are also built/tested by CI.                                                                                                                                                     | This is integration coverage, not a native-device performance benchmark.                                                                                             |

The current suite has no end-to-end e-commerce fixture and no actual-user
monitoring (RUM) collection. No benchmark report in this repository is a field
INP result. Browser timings, first-paint checks, build durations, and HMR
measurements are controlled laboratory measurements. An INP or other field
claim requires real-user telemetry collected from production users with a
documented sample window and population; do not infer it from Playwright or
build output. E-commerce performance, native-device performance, and production
RUM remain unmeasured.

## Compare same-machine timing reports

The full benchmark preflight runs the report-comparator unit tests before it
builds packages and runs browser parity. A report can be compared only after
its parity field says `passed`. To compare a candidate with a baseline, run the
same benchmark command on both revisions and keep both ignored local report
files under `/docs/roadmap`:

```sh
pnpm benchmark:vite
pnpm benchmark:compare \
  docs/roadmap/benchmark-results-<baseline-run-1>.json,docs/roadmap/benchmark-results-<baseline-run-2>.json \
  docs/roadmap/benchmark-results-<candidate-run-1>.json,docs/roadmap/benchmark-results-<candidate-run-2>.json
```

For valid comparison, both reports must have the same suite, workload, lockfile
hash, package/browser versions, operating system, architecture, CPU model and
count, Node version, and pnpm version. The reports must include successful
browser parity evidence and have at least 20 finite, non-negative raw timing
samples for every corresponding result. Within each comma-separated group, all
reports must come from the same source commit and have distinct run IDs. The
comparator pools each result's raw samples across the reports in that group.
Use at least two independent runs per revision for a release decision; a single
run remains useful for an exploratory check. A mismatch is an invalid
comparison, not a pass. In particular, do not compare CI timings with a laptop
report or compare different Node, pnpm, browser, dependency-lock, or workload
versions.

For each matching result, the comparator calculates the baseline median, the
nearest-rank p95, and median absolute deviation (MAD) from the raw baseline
samples. The candidate passes when its p95 is no greater than
`baseline p95 + 3 × baseline MAD`. This makes the timing allowance depend on
observed run-to-run spread. The CLI exits non-zero for an incompatible report
or a result outside this envelope. It does not compare output size or memory;
review those report fields beside the baseline and candidate, and retain their
raw assets when explaining a change. A timing pass is evidence for that one
workload/profile only, never a general CSSX-versus-framework ranking.

For release evidence, run and retain the task-specific parity/conformance
checks, `pnpm test:hmr`, and both benchmark commands. Compare at least two
reports per revision for each suite. Record the report paths,
revision SHAs, machine profile, exact package/browser versions, and comparator
output in the local task handoff. Keep lab measurements explicitly labeled.
