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
and Effect UI. The Effect UI project uses CSSX in its HTML host and includes the
host runtime in its build output. To make the CSSX native row use Rust, build the
addon and set `CSSX_NATIVE_COMPILER_PATH` to its platform binary before running
the suite.

On the reference macOS arm64 machine, the warmed build medians were 231 ms for
native CSSX, 800 ms for the Babel fallback, and 247 ms for Tailwind. Native
CSSX was about 3.5 times faster than its fallback and 6.5% faster than Tailwind
in this corpus. Native CSSX delivered 98,652 B gzip across initial-route assets;
Tailwind delivered 107,334 B. These are local fixture results, not a general
framework ranking.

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
