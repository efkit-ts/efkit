# Agent guide

This guide orients an agent that must read or change the source. It assumes you read the repository AGENTS.md first.

## Read in this order

1. [AGENTS.md](../AGENTS.md) for the repository rules and ownership.
2. [ARCHITECTURE.md](./ARCHITECTURE.md) for the design and the execution pipeline.
3. [PACKAGES.md](./PACKAGES.md) when you need a package.
4. [request-lifecycles.md](./request-lifecycles.md) before touching transport code.
5. The package AGENTS.md and README, when the package has them, before touching that package.
6. `node_modules/effect/AGENTS.md` before writing Effect code.

## Commands

- `pnpm install` installs dependencies.
- `pnpm check` runs typecheck, lint, knip, dependency-cruiser, tests, build, and
  format check.
- `pnpm changeset` records the release notes a pull request declares for the packages it changes.
- `pnpm typecheck` runs the Effect-aware TypeScript compiler.
- `pnpm lint` builds the workspace plugin and runs type-aware Oxlint with fixes applied.
- `pnpm knip` reports unused files, exports and dependencies (`knip.jsonc`).
- `pnpm deps` reports imports that break the package layering
  (`.dependency-cruiser.mjs`).
- `pnpm test` runs Vitest once.
- `pnpm build` builds the packages.
- `pnpm format:check` checks formatting.
- `pnpm example:cli Ada` runs the CLI example.
- `pnpm example:grpc` and `pnpm example:uws` run the gRPC and uWebSockets
  examples. The Kafka and protocols examples document their own commands in
  `apps/example-kafka/README.md` and `apps/example-protocols/README.md`.
- `pnpm benchmark` runs the benchmark suite and formats its report.

Node 24.11+ (24.x) or 26+ is required. The `package.json` `packageManager` field and `pnpm-lock.yaml` both pin pnpm 12.23.0.

## Where to look

| Task                                            | Start here                                                                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add or change a decorator                       | `packages/core/src/decorators`, `packages/utils/src/lib/apply-decorators.ts`                                                                                 |
| Add a provider binding                          | `packages/core/src/decorators/use-layer.ts`, `packages/core/src/services/effect-di-container.ts`, `packages/core/src/services/effect-runtime-session.ts`     |
| Change lifecycle ordering                       | `packages/app/src/services/application-runtime.ts`                                                                                                           |
| Change DI resolution                            | `packages/core/src/services/effect-di-container.ts`, `packages/core/src/services/effect-runtime-session.ts`, `packages/core/src/providers/plan-providers.ts` |
| Add an HTTP route                               | `packages/http/src/decorators`, `packages/http/src/events/request-lifecycle.ts`                                                                              |
| Add gRPC, CLI, WebSocket, or messaging handlers | the matching `packages/<pkg>/src/decorators` and events files                                                                                                |
| Add middleware                                  | `packages/events/src/decorators/on-stage.ts`, `packages/events/src/decorators/use-middleware.ts`, `packages/events/src/events/configure-events.ts`           |
| Add an oxlint rule                              | `packages/oxlint-plugin/src/rules`, `packages/oxlint-plugin/src/plugins/plugin.ts`                                                                           |
| Change shared TypeScript or Oxlint profiles     | `packages/config`                                                                                                                                            |
| Change application startup or shutdown          | `packages/app/src/bootstrap`, `packages/app/src/services/application-runtime.ts`                                                                             |
| Understand dispatch                             | `packages/events/src/services/event-bus.ts`, `packages/events/src/events/prepare-event-bus.ts`                                                               |
| Understand metadata                             | `packages/core/src/metadata/declarations.ts`, `packages/core/src/services/metadata-registry.ts`                                                              |
| Benchmark something                             | `apps/benchmark`                                                                                                                                             |

## Gotchas

- The oxlint plugin enforces one value export per file and architecture boundaries. Import through declared public entrypoints.
- Efkit-built libraries use standard decorators lowered by tsrs and never require
  `reflect-metadata`. An important third-party library may require it at its
  own host, test or tooling boundary; document that exception. Reject
  nonessential reflection-dependent libraries.
- Effect is pinned to 4.2.0 across the workspace.
- The typecheck allowlist in `tsconfig.json` names the unstable Effect exports
  the workspace intentionally uses. Review those APIs when updating Effect.
- Core never starts a server and never owns process exit.
- Metadata is declaration data, not resolved service instances.
- Application settings are immutable snapshots.
- Efkit lifecycle Promise continuations receive context explicitly. MikroORM's
  unit-of-work callbacks use its own context helpers for repository resolution.
- Preferred and compatibility names refer to the same contracts. See the vocabulary table in `docs/ARCHITECTURE.md`.
- For documentation-only changes, check formatting and links. Runtime suites are unnecessary unless apps or executable content change.
- `@efkit/config` is development-only. Do not add it to runtime dependencies.

## Existing documentation

- `README.md` covers API-level behavior and examples.
- `AGENTS.md` covers repository rules and ownership.
- `packages/AGENTS.md` and `apps/AGENTS.md` cover layout and naming rules.
- `docs/ARCHITECTURE.md` explains the design.
- `docs/PACKAGES.md` is the package reference.
- `docs/request-lifecycles.md` has the per-transport stage tables.
- `docs/ROADMAP.md` is the ordered future feature work. It is planning only.
- `docs/performance-philosophy.md` has the performance mission rules.
- A package's README, when it has one, covers package usage.
