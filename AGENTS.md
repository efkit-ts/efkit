# Repository guidelines

Applies repository-wide. Directory-local AGENTS.md files add scoped guidance.
READMEs document installation, public APIs and runtime behavior.

## Documentation

- Describe the current API and behavior with names verified against source; remove stale names and
  rename history rather than documenting their absence.
- Write only current behavior: no discussion residue, rejected alternatives, absent APIs, unused
  ideas or lists of unimplemented features. Keep proposed APIs in the roadmap or a spec. Retain
  explicit prohibitions and do not invent new ones from unused ideas.
- Rules live only in AGENTS.md files; guides and reference live in `docs/` behind pointers.
- A `docs/` document uses a lowercase kebab-case name, states its reader and kind on line 3, and is
  listed in [docs/README.md](./docs/README.md); `pnpm docs:check` enforces this with links, paths
  and anchors.
- TypeDoc cannot generate reflections for a side-effect-only entrypoint; link it as a module entry
  to a guide instead of registering it as a declaration entry.
- Changing [docs/roadmap.md](./docs/roadmap.md) also updates its mirror
  [#70](https://github.com/efkit-ts/efkit/issues/70) in the same task; see
  [Issue tracker](./docs/agents/issue-tracker.md).
- Naming or reading a term: see [GLOSSARY.md](./GLOSSARY.md).

## Architecture and ownership

- Efkit is a TypeScript application toolkit, not an HTTP platform: core has no default server,
  process-exit policy or separate HTTP execution model.
- Use Effect as the single execution backend for DI, resources and lifecycles. Modules, decorators,
  service keys and ordinary sync/Promise services are the primary user API; Efkit translates them
  into scoped Effect execution, so user modules need not write Effect code. Cached synchronous
  reads and Promise-facing APIs are boundary adapters, not separate engines; preserve existing
  public adapters unless an API migration is requested.
- Prefer Effect's built-in modules and APIs (`effect/http`, `effect/socket`, `Duration`, `Scope`,
  ...) over hand-written equivalents: Effect is allowed in every package, so wrap or configure it
  rather than reimplementing it.
- Before designing a feature or package or adding a dependency, scan the [Effect API adoption
  tracker](./docs/effect-adoption.md#effect-api-table) (including "Unlikely to be used") for
  modules that cover the need or are worth adopting, and suggest them to the user. Never use
  `rejected` or `unhelpful` modules; re-evaluate `unhelpful` rows when creating a package; maintain
  the table with the `effect-api-table` skill.
- Compose or return Effects inside hooks, providers and middleware; keep `Effect.runPromise` and
  `Effect.runSync` at host/API boundaries.
- Core depends on utils. Capability modules depend on core and other capabilities, never on app.
  App composes public core mechanisms with selected capabilities.
- Module-facing `ApplicationContext` stays in core; application creation, state and startup/shutdown
  policy stay in app. Core must not re-export app APIs.
- `@efkit/config` is development-only, outside the runtime dependency graph.
- Capabilities own metadata categories and interpretation, not independent registry or
  lifecycle-store implementations.
- Shared schema generators live in `@efkit/schema/generators`. `@efkit/schema-cli` writes their
  output and `@efkit/apidocs` serves it.
- Outbound abstractions (`MessagingAdapter`, `MessagingClient`, `messagingClient`) live in
  `@efkit/client`; framework-free message bytes, headers and codecs live in `@efkit/utils` and are
  re-exported by the client facade. `@efkit/messaging` is consume-only: a publish-only application
  never installs it.
- Preserve public entrypoints and exported names; never rename APIs to satisfy filename conventions.

## Source rules

- Follow [package guidelines](./packages/AGENTS.md) for library and tooling code and
  [example guidelines](./examples/AGENTS.md) for application layouts; a package's folder never
  changes its npm name.
- Each implementation file has at most one value export; type exports are unrestricted. Pure
  explicit re-export barrels preserve public APIs.
- Use declared public package exports across package boundaries: no private source/dist imports or
  self-imports through the package's public name.
- Respect checks on type-only imports, re-exports, aliases, `require` and dynamic imports; computed
  specifiers never bypass boundaries.
- Build capability decorators with `SetMetadata` and `applyDecorators` from `@efkit/core/extension`
  (also public core exports). `SetMetadata` writes one declaration; `applyDecorators` composes
  decorators and preserves target replacements. Use `metadata.add` for repeatable array declarations
  instead of repeated `SetMetadata` writes.

## Module authoring

[Module authoring](./docs/module-authoring.md) is required reading before adding or changing a
module, capability, decorator or adapter.

Build effective modules, not clever ones: learn from simpler frameworks, remove bloat, and add only
concepts the work needs.

- In hooks, use `module` for its own identity, registrations, provider lookup, declarations,
  settings and logging; use `app` only for `metadata`, `config` and `root`. A module never reads
  the module graph or filters other modules.
- Keep the init-to-start plan in a private field, never in a DI token made only for that handoff.
- Every capability declares a lifecycle and shares one options shape: `handlers` for inbound work
  and `middleware` for any side.
- Isolate each feature in a small helper; a private helper may sit beside its only caller, and a
  helper is shared only when a second caller exists.
- Middleware is the one cross-cutting mechanism everywhere: a `@Middleware()` class whose
  `@OnStage(Lifecycle, stage)` methods hook the lifecycle's stages.
- [Lifecycles](./docs/lifecycles.md) is required reading before touching transport, lifecycle or
  middleware code; it also gives the matching error-handler order.
- Register error handlers only in `errorHandlers`; add no default handler, ordering option or
  `ApplicationOptions` error handlers.
- Reuse existing names; add no public functions, names or module-level metadata keys just to
  simplify an implementation.
- Delete before adding.
- Leave the compiled event dispatch path untouched unless the task is about it; rerun
  `pnpm benchmark` when startup or dispatch code changes.

## Development and validation

[Development](./docs/development.md) covers commands and tooling.

- Use the Node.js and pnpm versions pinned in `package.json`. Reuse the existing toolchain: tsdown,
  tsrs, Rolldown, Oxlint, Oxfmt, Vitest, Knip and dependency-cruiser.
- Use `@effect/tsgo` for workspace type-checking and the TypeScript language server; tsrs owns
  type-aware `.ts`/`.tsx` linting, service-key analysis, decorator lowering and declaration
  emission; `@tsrx/oxc`'s bundled `oxlint-tsgolint` type-checks `.tsrx` files only.
- Efkit libraries use standard decorators lowered by tsrs; they never use `reflect-metadata` or a
  reflection-based execution path for execution, metadata or DI.
- Prefer third-party libraries that do not require `reflect-metadata`. Accept a selected library's
  requirement only when the library is important; otherwise reject it. Document why and isolate
  its initialization in the host, application, test or tooling boundary; Efkit libraries never
  depend on it.
- Keep the Effect dependency pin consistent across packages.
- Keep package builds independent of workspace source aliases.
- Run non-test tooling, including release and documentation workflows, on Bun unless a required
  library cannot run there.
- Start with affected tests and type-checking; run `pnpm check` for changes spanning runtime,
  compiler or policy boundaries.
- Treat every warning from a build, type-check, lint, test or docs check as an error: read the full
  output, fix it at its cause, never silence it with a diagnostics directive, and report unresolved
  warnings with the reason. Unstable and experimental Effect APIs are accepted; their warnings are
  disabled through the plugin's `diagnosticSeverity`.
- Use Conventional Commits; releases follow [Releasing](./docs/releasing.md).
- Before pushing, squash-rebase multiple unpushed commits into one, preserving authorship, the
  highest release impact and breaking-change details. Never rewrite a commit already published to a
  remote.
- Never use the GitHub CLI (`gh`).
- Run at most 4 subagents at the same time; more exceed the model's rate limit.
- For documentation-only changes, check formatting and links; runtime suites are unnecessary unless
  apps or executable content change.

## Release channels

- `main` publishes stable versions; `next` publishes alpha prereleases, and after a stable release
  automatic prereleases advance to the next minor without going backwards relative to published
  versions.
- The documentation selector lists the latest stable version and the newest alpha when it is later.
  Preserve historical documentation URLs; deploy live documentation from `main` only.
- Preserve automatic version selection and the manual version override on `main` and `next`.
  Publish a supplied version exactly as entered, including `-alpha.N` on `next`, or reject it. Keep
  CI and Docs independent of package publication; enable a paused Release workflow only with
  approval.

## Performance and maintainability

[Performance](./docs/performance.md) is required reading before a runtime performance change.

- Prefer indexed lookups, smaller-set intersections, early exits and reused immutable plans over
  repeated nested scans.
- Cache definitions and committed bindings, not contexts, mutable results, permissions that can
  change, or incomplete acquisitions.
- Preserve ordering, cancellation, scoped cleanup and original error identity when reducing
  wrappers or Promise scheduling.
- Resolve static work at build time or bootstrap: compile hook, lifecycle and route plans eagerly,
  resolve hook getters once, and keep synchronous fast paths free of Effect allocation. Keep
  request-dependent data, Effect context, tracing/log observation, cancellation and scoped cleanup
  at runtime.
- Optimize startup without sacrificing warmed runtime: keep default runtime optimizations on, using
  a lazy path when it can preserve steady-state behavior; report one-time first-use cost separately
  and verify warm throughput and CPU did not regress.
- Keep the startup module graph lean: import Effect subpaths (`effect/Effect`, `effect/Schema`,
  `effect/http/HttpServerResponse`) instead of root `effect` or `effect/http` barrels when only
  part is needed. Load optional feature dependencies (uploads, JWT/crypto, encoding, rate limiting,
  static files, schema compilers) inside the feature on first use through declared public package
  exports; cache loaded modules and layers so later requests add no dynamic-import, Promise or
  Effect hops.
- Schema decoding uses mixed compilation: AOT static decoders for exported schemas, lazy JIT
  fallback for inline or dynamically constructed schemas, interpreter as the final fallback.
  Install the AOT module before JIT enablement or schema construction, and skip compiler loading
  for `Schema.Unknown` and unused payloads. Effect 4.2's unstable schema compiler APIs are
  intentionally used.
- Treat functions over 30 lines as review signals, not automatic defects. Extract meaningful
  responsibilities rather than arbitrary helper chains.
- Use non-whitespace lines to find refactoring candidates, treating 300 lines as a review trigger,
  not a target. Optimize for total code removed and clear responsibility, not file count: a cohesive
  800-line file beats many tiny fragments. Apply SOLID: one reason to change per module or class,
  depend on abstractions, separate policy from mechanism, split only when responsibilities change
  independently; large scenario-rich test files may stay cohesive. Share stable predicates and
  AST/file-shape inspection when multiple rules enforce the same notion, parameterizing policy
  differences instead of duplicating them.
- After refactoring, report non-whitespace LOC before and after (excluding blank lines and comments,
  counting only what the reference supports), say when total size did not shrink, and run affected
  tests and type-check.
- Benchmark identical workloads before and after with warmups and repeated, interleaved samples.
  Report operation counts and label synthetic results; never present synthetic results as
  whole-application speedups. Measure cold startup separately from throughput and server CPU; warm
  competing schemas or samples equally and do not confuse first-run tiering or module loading with
  steady-state cost. Schema optimization is a self-comparison, not a cross-framework benchmark.
- Profile build time and cold startup as well as request throughput: Vite plugin package scans and
  external Effect module loading can dominate. Bundle and minify server output when it reduces
  startup without hurting warmed throughput, and patch or cache third-party build scans when they
  are the bottleneck.
- Treat client bundle size caps as regression references, not hard limits: shrink or split the
  bundle first, and update the cap when a legitimate feature requires it. When benchmarking UI
  frameworks, keep fixtures at feature parity (including head metadata) and verify both SSR HTML
  and hydrated DOM content.
- Keep browser bundles tree-shakeable: mark side-effect-free packages accurately, list
  side-effectful server route modules explicitly in `sideEffects`, import Effect subpaths, and
  lazy-load feature runtimes such as `effect/Stream` when initial hydration does not need them.
- A change to shared runtime, middleware or lifecycle code stays only after correctness and
  performance checks pass across HTTP, WebSocket and messaging.

## Test coverage

- Unit tests do not bind real sockets; a test that listens on or connects to a port is named
  `*.integration.test.ts`.
- Every test runs on Bun, Node and Node with uWebSockets.js. Use `#test-platform` for platform
  services and the HTTP host so each target exercises the same case; uWebSockets.js adapter and
  example tests run only on the uWebSockets.js target because Bun cannot load that Node addon.
- Never pin a test to a runtime just because it fails there: decide whether the test or the
  application is wrong. Restrict a test to a platform only when the feature's core library is
  unavailable on that runtime or requires a different library, and document the reason beside the
  target in `vitest.config.ts`.
- Tests never depend on runtime-specific garbage-collection flags or APIs; use `collectGarbage()`
  from `#test-platform` for deterministic collection.
- Preserve behavioral coverage before reducing test size; passing remaining tests does not prove
  equivalence.
- Review test files over 400 lines for overlap, keeping distinct cancellation, concurrency,
  visibility, rollback and disposal cases.
- Consolidate duplicate fixtures or parameterize equivalent scenarios, retaining unique assertions
  and sync/Promise/Effect failure variants.
- Add focused regressions for behavior a fix changes; test behavior, not constants or language
  defaults.

## Scoped guidance

Source orientation: [architecture](./docs/architecture.md), [packages](./docs/packages.md) and the
[documentation index](./docs/README.md) (where-to-look table).

Scoped rules: [Core](./packages/core/core/AGENTS.md),
[Application host](./packages/core/app/AGENTS.md),
[Events and middleware](./packages/core/events/AGENTS.md),
[Feature flags](./packages/extensions/feature/AGENTS.md),
[Compiler](./packages/core/compiler/AGENTS.md), [Utilities](./packages/core/utils/AGENTS.md),
[Shared configuration](./packages/core/config/AGENTS.md),
[Oxlint plugin](./packages/core/oxlint-plugin/AGENTS.md), [UI features](./packages/ui/AGENTS.md).

## Learning more about Effect

Before writing Effect code, read `node_modules/effect/AGENTS.md` in full and follow its links. For
an API or concept the guide does not cover, search `node_modules/effect/src`.

## Agent skills

- **Issue tracker**: issues and specs live in GitHub Issues; use the GitHub REST API. See
  [issue tracker](./docs/agents/issue-tracker.md).
- **Triage labels**: use the canonical triage labels in
  [triage-labels.md](./docs/agents/triage-labels.md).
- **Domain docs**: this is a single-context repo; consult the root glossary and relevant ADRs via
  [domain docs](./docs/agents/domain.md).
