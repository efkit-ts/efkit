# Repository guidelines

Applies repository-wide. Directory-local AGENTS.md files add scoped guidance.
READMEs document installation, public APIs and runtime behavior.

## Documentation

- Describe the current API and behavior using names verified against source.
  Remove stale names and rename history instead of documenting their absence.
- Do not add discussion residue, rejected alternatives, or lists of features
  we do not implement. Do not name an absent API or unused idea just to say
  we do not use it; retain only explicit prohibitions.
- Keep proposed APIs in clearly labeled plans, not current API documentation.
  Preserve explicit prohibitions; do not invent new ones from unused ideas.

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
- Before designing a feature or package, or adding a dependency, check the
  [Effect API adoption tracker](./docs/effect-adoption.md#effect-api-table) for
  modules that cover the need. Never use `rejected` or `unhelpful` modules.
  Re-evaluate `unhelpful` rows whenever a new package is created. Skip the
  table's "Unlikely to be used" section unless the user asks. Maintain the
  table with the `effect-api-table` skill.
- Compose or return Effects inside hooks, providers and middleware; keep
  `Effect.runPromise` and `Effect.runSync` at host/API boundaries.
- Core depends on utils. Capability modules depend on core and other capabilities,
  never on app. App composes public core mechanisms with selected capabilities.
- Module-facing `ApplicationContext` stays in core; application creation, state
  and startup/shutdown policy stay in app. Core must not re-export app APIs.
- `@efkit/config` is development-only, outside the runtime dependency graph.
- Capabilities own metadata categories and interpretation, not independent
  registry or lifecycle-store implementations.
- Schema generation lives in `@efkit/schema-cli`, not in the modules that
  declare the metadata.
- Preserve public entrypoints and exported names. Do not rename APIs just to
  satisfy filename conventions.

## Source rules

- Follow [package guidelines](./packages/AGENTS.md) for library and tooling code
  and [example guidelines](./apps/AGENTS.md) for application layouts.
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

Goal: effective modules, not clever ones. Learn from simpler frameworks; remove
bloat; do not copy their structure or add concepts to match it.

- A hook is `(module, app)`. A module reads only its own `module.uses`,
  `module.get`, `module.useLayer`, `module.logger` and the app's `metadata`,
  `config` and `root`. It never reads the module graph or filters other modules.
- Init declares what the module adds (`useLayer`, handing off with a `use`) and
  computes a plan. Start runs what must keep running. Pass the plan from init to
  start in a private field on the module instance, not a DI token made only for
  that handoff.
- Isolate each feature in a small helper. Private helpers may sit beside their
  only caller; share a helper only when a second caller exists.
- Modules that drive an external client take an `adapter` token option
  (`Adapter` in `@efkit/core/extension`) and resolve it with `resolveAdapter`.
  A transport's shorthand returns an `AdapterDefinition` (token plus provider).
  One adapter class implements the capability interfaces it supports
  (`MessagingAdapter`, `ClientAdapter`) over one shared connection; pass the
  definition to one decorator and its token to the other. Outbound abstractions
  (`MessagingClient`, `MessagingCodec`, `JsonMessageCodec`, `messagingClient`) live in
  `@efkit/client`; `@efkit/messaging` is consume-only and a publish-only app never installs it.
- Every capability has a lifecycle and takes the same options shape: `handlers`
  for the inbound side (`UseHttp`, `UseMessaging`) and `middleware` for any side
  (`UseClient` has middleware only). Middleware is one concept everywhere: a
  `@Middleware()` class whose `@OnStage(Lifecycle, stage)` methods hook the
  lifecycle's stages. Do not add a second interceptor or hook mechanism.
- Module shorthands (`UseEvents`, `UseHttp`, `UseHealth`, `UseHealthService`, `UseCli`) take
  `LazyOptions` (a value or a generator) and are built with `createDecorator`. Options the
  decorator reads at decoration time (`handlers`, `middleware`, `errorHandlers`, routes, an
  adapter definition) are its separate static argument; supply DI-driven transport
  configuration through the generator. RPC servers (`grpcServer`, `trpcServer`, `UseGrpc`,
  `UseTrpc`) take their runtime options as `LazyOptions`; options
  that shape the described document (`basePath`) are read at declaration: a value,
  or a generator that reads nothing. A generator that reads a provider mounts a
  wildcard route instead and leaves the described document without that prefix.
- Error handlers register only in `errorHandlers`. A failure tries the failing
  module's list, then the root module's; within a list the first match in array
  order wins and an unmarked handler is the catch-all. Do not add a default
  handler, an ordering option or error handlers in `ApplicationOptions`.
- Reuse existing names. Do not add public functions, names or module-level
  metadata keys to simplify an implementation.
- Delete before adding. Report line counts without blank lines or comments and
  count only what the reference supports. Say so when size did not shrink.
- Leave the compiled event dispatch path untouched unless the task is about it,
  and rerun the gate benchmark when startup or dispatch code changes.

## Development and validation

- Use Node.js 24.11+ (24.x) or 26+ and pnpm 12.23.0. Reuse tsdown,
  tsrs, Rolldown, Oxlint, Oxfmt, Vitest, Knip and dependency-cruiser.
- Use `@effect/tsgo` for workspace type-checking and the TypeScript language
  server, and `oxlint-tsgolint` for type-aware linting. Keep tsrs for service-key
  analysis, decorator lowering and declaration emission.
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
- Declare the release notes of a change to a publishable package in a
  changeset: run `pnpm changeset` in the pull request's branch. Releases follow
  [releasing](./docs/RELEASING.md).
- Never use the GitHub CLI (`gh`).
- `pnpm check` runs build, typecheck, lint, knip, dependency-cruiser, tests and
  formatting. `pnpm lint` builds the workspace plugin before loading profiles.
- `pnpm knip` reports unused files, exports and dependencies. Its configuration
  skips build output and the dependencies the scaffolder's templates generate.
- `pnpm deps` checks the package layering above over resolved imports, type-only
  ones included. `.dependency-cruiser.mjs` derives public entrypoints from each
  package manifest. Layering inside an application stays with the Oxlint preset.
- For documentation-only changes, check formatting and links; runtime suites
  are unnecessary unless apps or executable content change.

## Performance and maintainability

- Prefer indexed lookups, smaller-set intersections, early exits and reused
  immutable plans over repeated nested scans.
- Cache definitions and committed bindings, not contexts, mutable results,
  permissions that can change, or incomplete acquisitions.
- Preserve ordering, cancellation, scoped cleanup and original error identity
  when reducing wrappers or Promise scheduling.
- Treat functions over 30 lines as review signals, not automatic defects.
  Extract meaningful responsibilities rather than arbitrary helper chains.
- Keep cognitive complexity within the configured Sonar limit. Fix legitimate
  findings rather than excluding files or suppressing them to pass a gate.
- Benchmark identical workloads before and after changes, with warmups and
  repeated/interleaved samples. Report operation counts and label synthetic
  results; do not present them as whole-application speedups.

## Test coverage

- Unit tests do not bind real sockets. A test that listens on or connects to a
  port is named `*.integration.test.ts`; `pnpm test` skips it and
  `pnpm test:integration` runs it, as the CI integrations job does.
- Preserve behavioral coverage before reducing test size. Passing remaining
  tests does not prove coverage equivalence.
- Review test files over 400 lines for overlap, but do not remove distinct
  cancellation, concurrency, visibility, rollback or disposal cases.
- Consolidate duplicate fixtures or parameterize equivalent scenarios while
  retaining unique assertions and sync/Promise/Effect failure variants.
- Add focused regressions for behavior changed by a fix; avoid tests that only
  restate constants or language behavior.

## Scoped guidance

Source orientation for agents: [ARCHITECTURE](./docs/ARCHITECTURE.md),
[PACKAGES](./docs/PACKAGES.md) and [AGENT-GUIDE](./docs/AGENT-GUIDE.md).

- [Core](./packages/core/AGENTS.md)
- [Application host](./packages/app/AGENTS.md)
- [Events and middleware](./packages/events/AGENTS.md)
- [Compiler](./packages/compiler/AGENTS.md)
- [Utilities](./packages/utils/AGENTS.md)
- [Shared configuration](./packages/config/AGENTS.md)
- [Oxlint plugin](./packages/oxlint-plugin/AGENTS.md)

## Learning more about Effect

This repository uses the Effect TypeScript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
completely, and follow the links in the file when required.

If the guide does not cover a particular Effect API or concept, search the
source code in `node_modules/effect/src`.
