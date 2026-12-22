# Repository guidelines

Applies repository-wide. Directory-local AGENTS.md files add scoped guidance.
READMEs document installation, public APIs and runtime behavior.

## Documentation

- Describe the current API and behavior using names verified against source.
  Remove stale names and rename history instead of documenting their absence.
- Do not add discussion residue, rejected alternatives, or lists of features
  we do not implement. Do not name an absent API or unused idea just to say
  we do not use it; retain only explicit prohibitions.
- Keep proposed APIs in the roadmap or in a spec, not in current API
  documentation. Preserve explicit prohibitions; do not invent new ones from
  unused ideas.
- Rules live only in AGENTS.md files. Guides and reference material live in
  `docs/` and are reached by pointers.
- A document under `docs/` has a lowercase kebab-case name, states its reader
  and kind in line 3, and is listed in `docs/README.md`, which `pnpm docs:check`
  enforces together with links, paths and anchors.
- A change to [docs/roadmap.md](./docs/roadmap.md) also updates the issue that
  mirrors it, [#70](https://github.com/efkit-ts/efkit/issues/70), in the same
  task; see [Issue tracker](./docs/agents/issue-tracker.md).
- Naming or reading a term: see [GLOSSARY.md](./GLOSSARY.md).

## Architecture and ownership

- Efkit is a TypeScript application toolkit, not an HTTP platform. Do not add a
  default server, process-exit policy or separate HTTP execution model to core.
- Use Effect as the single execution backend for DI, resources and lifecycles.
  Modules, decorators, service keys and ordinary sync/Promise services are the
  primary user API. Efkit translates them into scoped Effect execution; user
  modules need not write Effect code.
  Cached synchronous reads and Promise-facing APIs are boundary adapters, not
  separate engines. Preserve existing public adapters unless an API migration
  is explicitly requested.
- Prefer Effect's built-in modules and APIs (`effect/http`, `effect/socket`,
  `Duration`, `Scope`, ...) over hand-written equivalents. Effect is an allowed
  dependency of every package; wrap or configure what it provides rather than
  reimplementing it.
- Before designing a feature or package, or adding a dependency, scan the
  [Effect API adoption tracker](./docs/effect-adoption.md#effect-api-table),
  including its "Unlikely to be used" section, for modules that cover the need
  and for unused modules worth adopting, and suggest them to the user. Never
  use `rejected` or `unhelpful` modules. Re-evaluate `unhelpful` rows whenever
  a new package is created. Maintain the table with the `effect-api-table`
  skill.
- Compose or return Effects inside hooks, providers and middleware; keep
  `Effect.runPromise` and `Effect.runSync` at host/API boundaries.
- Core depends on utils. Capability modules depend on core and other capabilities,
  never on app. App composes public core mechanisms with selected capabilities.
- `packages/core` holds the building blocks (`utils`, `core`, `app`, `events`) and the
  tooling (`compiler`, `config`, `oxlint-plugin`). Each capability has a folder under
  `packages/`, named after its documentation page and holding that capability's packages.
  `packages/extensions` holds the extension packages. A package's folder never changes its
  npm name.
- Module-facing `ApplicationContext` stays in core; application creation, state
  and startup/shutdown policy stay in app. Core must not re-export app APIs.
- `@efkit/config` is development-only, outside the runtime dependency graph.
- Capabilities own metadata categories and interpretation, not independent
  registry or lifecycle-store implementations.
- Shared schema generators live in `@efkit/schema/generators`.
  `@efkit/schema-cli` writes their output and `@efkit/apidocs` serves it.
- Outbound abstractions (`MessagingAdapter`, `MessagingClient`,
  `messagingClient`) live in `@efkit/client`. Framework-free message bytes,
  headers and codecs live in `@efkit/utils` and are re-exported by the client
  facade. `@efkit/messaging` is consume-only: a publish-only application never
  installs it.
- Preserve public entrypoints and exported names. Do not rename APIs just to
  satisfy filename conventions.

## Source rules

- Follow [package guidelines](./packages/AGENTS.md) for library and tooling code
  and [example guidelines](./examples/AGENTS.md) for application layouts.
- Each implementation file has at most one value export. Type exports are
  unrestricted; pure explicit re-export barrels preserve public APIs.
- Use declared public package exports across package boundaries. Do not use
  private source/dist imports or self-import a package through its public name.
- Respect checks on type-only imports, re-exports, aliases, `require` and dynamic
  imports. Do not bypass boundaries with computed specifiers.
- Reuse `SetMetadata` and `applyDecorators` from `@efkit/core/extension` when
  building capability decorators. Both are also public core exports.
  `SetMetadata` writes a single declaration; `applyDecorators` composes decorators
  and preserves target replacements. Use `metadata.add` for repeatable array
  declarations instead of repeated `SetMetadata` writes.

## Module authoring

Authoring or changing a module, capability, decorator or adapter: read
[Module authoring](./docs/module-authoring.md) first.

Goal: effective modules, not clever ones. Learn from simpler frameworks; remove
bloat; do not copy their structure or add concepts to match it.

- In hooks, use `module` for its own identity, registrations, provider lookup
  and declarations, settings and logging. Use `app` only for `metadata`,
  `config` and `root`. A module never reads the module graph or filters other
  modules.
- The plan handed from init to start never travels in a DI token made only for
  that handoff.
- Every capability has a lifecycle and takes the same options shape: `handlers`
  for the inbound side and `middleware` for any side.
- Isolate each feature in a small helper. Private helpers may sit beside their
  only caller; share a helper only when a second caller exists.
- Middleware is one concept everywhere: a `@Middleware()` class whose
  `@OnStage(Lifecycle, stage)` methods hook the lifecycle's stages. Do not add a
  second interceptor or hook mechanism.
- Before touching transport, lifecycle or middleware code, read
  [Lifecycles](./docs/lifecycles.md), which also gives the matching order of
  error handlers.
- Error handlers register only in `errorHandlers`. Do not add a default handler,
  an ordering option or error handlers in `ApplicationOptions`.
- Reuse existing names. Do not add public functions, names or module-level
  metadata keys to simplify an implementation.
- Delete before adding. Report line counts without blank lines or comments and
  count only what the reference supports. Say so when size did not shrink.
- Leave the compiled event dispatch path untouched unless the task is about it,
  and rerun `pnpm benchmark` when startup or dispatch code changes.

## Development and validation

Commands and tooling: see [Development](./docs/development.md).

- Use Node.js 24.11+ (24.x) or 26+ and pnpm 12.30.1. Reuse tsdown,
  tsrs, Rolldown, Oxlint, Oxfmt, Vitest, Knip and dependency-cruiser.
- Use `@effect/tsgo` for workspace type-checking and the TypeScript language
  server. Keep tsrs for type-aware linting of `.ts` and `.tsx`, service-key
  analysis, decorator lowering and declaration emission. `@tsrx/oxc` uses its
  bundled `oxlint-tsgolint` only to type-check `.tsrx` files.
- Efkit-built libraries use standard decorators lowered by tsrs and never
  require or use `reflect-metadata` for their own execution, metadata or DI.
  Do not add a legacy-decorator or reflection-based Efkit execution path.
- Prefer third-party libraries that do not require `reflect-metadata`. If an
  explicitly selected library requires it, accept that requirement when the
  library is important; otherwise reject it. Document the reason and isolate its
  initialization in the host, application, test or tooling boundary. This
  exception does not make an Efkit-built library require `reflect-metadata`.
- Keep the Effect dependency pin consistent across packages.
- Keep package builds independent of workspace source aliases.
- Start with affected tests and type-checking; run `pnpm check` for changes
  spanning runtime, compiler or policy boundaries.
- Treat a warning from a build, type-check, lint, test or documentation check
  like an error: resolve it, and report it only when it cannot be resolved,
  with the reason. Read the full output, not only the lines that say `error`.
  Unstable and experimental Effect APIs are accepted; their warnings are turned off through the
  plugin's `diagnosticSeverity`. Fix any other warning, such as a code smell, at its cause; never
  silence it with a diagnostics directive.
- Use Conventional Commits. The commit-msg hook validates messages with
  commitlint; the pre-commit hook fixes and formats staged files. Releases
  follow [releasing](./docs/releasing.md).
- Before pushing, use a squash rebase to combine multiple unpushed commits into
  one, preserving authorship, the highest release impact and breaking-change
  details.
  Never rewrite a commit already published to a remote.
- Never use the GitHub CLI (`gh`).
- Run at most 4 subagents at the same time; more exceed the model's rate
  limit.
- `pnpm lint` builds the workspace plugin before loading profiles.
- The `pnpm knip` configuration skips build output and the dependencies the
  scaffolder's templates generate.
- `.dependency-cruiser.mjs` derives public entrypoints from each package
  manifest. Layering inside an application stays with the Oxlint preset.
- For documentation-only changes, check formatting and links; runtime suites
  are unnecessary unless apps or executable content change.

## Release channels

- `main` publishes stable versions. `next` publishes alpha prereleases; after
  a stable release, automatic prereleases advance to the next minor without
  going backwards relative to published versions.
- The documentation selector lists the latest stable version, and the newest
  alpha when it is a later version. Preserve historical documentation URLs,
  but do not deploy live `next` documentation.
- Preserve automatic version selection and the manual version override on
  `main` and `next`. A supplied version must be published exactly as entered,
  including the `-alpha.N` suffix for `next`, or rejected. CI and Docs stay
  independent of package publication. Do not enable a paused Release workflow
  without approval.

## Performance and maintainability

A runtime performance change: read [Performance](./docs/performance.md) first.

- Prefer indexed lookups, smaller-set intersections, early exits and reused
  immutable plans over repeated nested scans.
- Cache definitions and committed bindings, not contexts, mutable results,
  permissions that can change, or incomplete acquisitions.
- Preserve ordering, cancellation, scoped cleanup and original error identity
  when reducing wrappers or Promise scheduling.
- Treat functions over 30 lines as review signals, not automatic defects.
  Extract meaningful responsibilities rather than arbitrary helper chains.
- Benchmark identical workloads before and after changes, with warmups and
  repeated/interleaved samples. Report operation counts and label synthetic
  results; do not present them as whole-application speedups.
- A change to shared runtime, middleware or lifecycle code stays only after
  correctness and performance checks pass across HTTP, WebSocket and messaging.

## Test coverage

- Unit tests do not bind real sockets. A test that listens on or connects to a
  port is named `*.integration.test.ts`; `pnpm test` skips it and
  `pnpm test:integration` runs it, as the CI `integration` job does.
- A test runs once, on Bun, the default runtime. It runs on another runtime or
  host only when the code under test does not behave the same on each:
  - Its behavior depends on the host or runtime library the application runs
    on, such as Bun's server, `node:http` or uWebSockets.js, or it branches on
    the runtime or host. Such a test is a `*.platform.test.ts` file serving
    through `#test-host`; `pnpm test:platform` runs it on Bun, Node and Node
    with uWebSockets.js, and `pnpm platform:check` requires one for every
    package source file that branches on the runtime or host.
  - A library it depends on runs on only one runtime, such as uWebSockets.js
    or tsrs's synchronous API on Node. Name the library and the missing
    runtime capability next to the test's target in `vitest.config.ts`.

  Using a runtime API that both runtimes document the same way, such as
  `node:*` modules, `Buffer` or `DecompressionStream`, is not a reason. Neither
  is a failure on Bun: decide first whether the test or the application is
  wrong, and fix that.

- In a test, build tooling a project declares for Node (`node`, `pnpm`,
  `tsdown`, `vite`) runs on Node from the path; the application under test
  runs on `process.execPath`. Do not repeat a platform case as a unit test.
- Preserve behavioral coverage before reducing test size. Passing remaining
  tests does not prove coverage equivalence.
- Review test files over 400 lines for overlap, but do not remove distinct
  cancellation, concurrency, visibility, rollback or disposal cases.
- Consolidate duplicate fixtures or parameterize equivalent scenarios while
  retaining unique assertions and sync/Promise/Effect failure variants.
- Add focused regressions for behavior changed by a fix; avoid tests that only
  restate constants or language behavior.

## Scoped guidance

Source orientation for agents: [architecture](./docs/architecture.md),
[packages](./docs/packages.md) and the [documentation index](./docs/README.md),
which carries the where-to-look table.

- [Core](./packages/core/core/AGENTS.md)
- [Application host](./packages/core/app/AGENTS.md)
- [Events and middleware](./packages/core/events/AGENTS.md)
- [Feature flags](./packages/extensions/feature/AGENTS.md)
- [Compiler](./packages/core/compiler/AGENTS.md)
- [Utilities](./packages/core/utils/AGENTS.md)
- [Shared configuration](./packages/core/config/AGENTS.md)
- [Oxlint plugin](./packages/core/oxlint-plugin/AGENTS.md)
- [UI features](./packages/ui/AGENTS.md)

## Learning more about Effect

This repository uses the Effect TypeScript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
completely, and follow the links in the file when required.

If the guide does not cover a particular Effect API or concept, search the
source code in `node_modules/effect/src`.

## Agent skills

### Issue tracker

Issues and specs live in this repository's GitHub Issues; use the GitHub REST API, not `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the canonical labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

This is a single-context repo; consult the root glossary and relevant ADRs when present. See `docs/agents/domain.md`.
