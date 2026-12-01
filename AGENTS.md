# Agent instructions

Use this file as the repository entry point for coding agents. Read
[CONTRIBUTING.md](CONTRIBUTING.md), [COMPATIBILITY.md](COMPATIBILITY.md), and
the relevant package README before changing a public API or generated artifact.

## CSSX authoring rules

- CSSX styles are discovered from explicit imported calls: <code>sx()</code>,
  <code>create()</code>, <code>props()</code>, and <code>variants()</code>. Keep every
  utility string static and complete inside a CSSX call so the build can emit
  its rule.
- Ordinary <code>className</code> strings remain caller-owned and pass through. Do not
  silently rewrite classes, execute application configuration, scan arbitrary
  runtime values, or add global source discovery.
- Use <code>props()</code> to compose compiled CSSX styles in input order. It does not
  merge external class strings or promise compatibility with every
  <code>tailwind-merge</code> configuration.
- Keep Tailwind plugins, <code>@apply</code>, CSS imports, and other host-owned styling in
  the host build unless a documented CSSX API explicitly supports them.
- Preserve the documented versioned manifests and runtime/compiler ABI. For a
  format change, update its migration path, compatibility fixtures, package
  contract, and <code>CHANGELOG.md</code> together.

## Work and verification

- Make one local branch for each task. Use <code>gh stack add &lt;task-id&gt;</code> for a new
  task and focused <code>-02</code>, <code>-03</code> layers for large work. Check <code>gh stack view
  --short</code> before handing the stack to a human reviewer.
- Keep <code>/docs/</code> and <code>/tasks/</code> local. They are ignored roadmap and audit records;
  never stage or commit them. Stage explicit implementation paths.
- Do not publish packages, rename packages, push branches, open PRs, submit a
  stack, or merge without explicit maintainer authorization.
- Run <code>pnpm format:check</code>, <code>pnpm lint</code>, and <code>pnpm typecheck</code> for code changes.
  Run focused tests for the affected surface and <code>pnpm test:release</code> for the
  full non-visual release gate. Framework browser tests and examples may need
  local loopback access. If sandbox permissions block a test, record the
  environment failure and rerun with the required local permission when
  available.
- For performance changes, prove browser and output parity before timing. Keep
  raw reports, machine profile, workload, and unfavorable results in the local
  ignored roadmap record. Do not describe lab measurements as field data.
