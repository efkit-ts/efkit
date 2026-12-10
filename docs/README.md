# Documentation

> For agents and contributors. Kind: index.

Every document in this repository, what it holds, and when to reach it. The kinds are defined in [GLOSSARY.md](../GLOSSARY.md).

## Entry documents

| Document                      | Kind               | Reach it when                                                                 |
| ----------------------------- | ------------------ | ----------------------------------------------------------------------------- |
| [AGENTS.md](../AGENTS.md)     | rules              | Always loaded. It holds the repository-wide rules and the pointers into docs. |
| [GLOSSARY.md](../GLOSSARY.md) | glossary           | Naming or reading a term of the domain or of the documentation.               |
| [README.md](../README.md)     | user documentation | Using Efkit: install and API behavior.                                        |

## Documents in docs/

| Document                                                                     | Kind         | Holds                                                                            | Reach it when                                                  |
| ---------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [architecture.md](./architecture.md)                                         | reference    | The design: the model, the pipeline, dependency injection, scoped execution.     | You need to know how or why the runtime works.                 |
| [packages.md](./packages.md)                                                 | reference    | The package map: purpose, entrypoints, key files, exports, tests.                | You need the package or file that owns something.              |
| [lifecycles.md](./lifecycles.md)                                             | reference    | Stage tables per transport, with middleware, error handlers and budgets.         | You touch transport, lifecycle or middleware code.             |
| [module-authoring.md](./module-authoring.md)                                 | guide        | Authoring modules, capabilities, decorators and adapters.                        | You add or change a module, capability, decorator or adapter.  |
| [performance.md](./performance.md)                                           | guide        | A performance change: profile first, the workflow, the record, the comparison.   | You change runtime code for speed.                             |
| [development.md](./development.md)                                           | procedure    | Prerequisites, commands and tooling.                                             | You install, run, check or build.                              |
| [releasing.md](./releasing.md)                                               | procedure    | The release channels and steps.                                                  | You prepare, cut or verify a release.                          |
| [roadmap.md](./roadmap.md)                                                   | roadmap      | Open work, ordered by milestone.                                                 | You pick what to build, or check whether something is planned. |
| [plans/README.md](./plans/README.md)                                         | index        | Milestone 3 execution plans, one per item, in execution order.                   | You start work on a milestone 3 item.                          |
| [plans/32-cloudevents-event-shape.md](./plans/32-cloudevents-event-shape.md) | procedure    | The CloudEvents 1.0 migration steps.                                             | You implement roadmap item 32.                                 |
| [plans/36-module-config-policy.md](./plans/36-module-config-policy.md)       | procedure    | The `unique` module option, the ProviderModule removal, and the init-hook audit. | You implement roadmap item 36.                                 |
| [plans/34-docs-site-ui.md](./plans/34-docs-site-ui.md)                       | procedure    | The React and shadcn/ui migration and the version selector.                      | You implement roadmap item 34.                                 |
| [plans/33-extensions-regrouping.md](./plans/33-extensions-regrouping.md)     | procedure    | The Extensions section, the schema-generator split, and the package moves.       | You implement roadmap item 33.                                 |
| [plans/35-config-adapter-pattern.md](./plans/35-config-adapter-pattern.md)   | procedure    | The `@UseConfig` adapter pattern and the config capability documentation.        | You implement roadmap item 35.                                 |
| [effect-adoption.md](./effect-adoption.md)                                   | decision log | Which Effect modules Efkit uses, rejects or has yet to decide on.                | You design a feature, add a package or upgrade Effect.         |
| [agents/issue-tracker.md](./agents/issue-tracker.md)                         | reference    | Where issues live and how to work them.                                          | A skill reads or writes issues.                                |
| [agents/triage-labels.md](./agents/triage-labels.md)                         | reference    | The triage label strings.                                                        | A skill applies a triage role.                                 |
| [agents/domain.md](./agents/domain.md)                                       | reference    | How skills consume the glossary and ADRs.                                        | A skill looks for domain vocabulary or decisions.              |

## Where to look

| Task                                            | Start here                                                                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Add or change a decorator                       | `packages/core/src/decorators`, `packages/utils/src/lib/apply-decorators.ts`                                                                                 |
| Add a provider binding                          | `packages/core/src/decorators/use-layer.ts`, `packages/core/src/services/effect-di-container.ts`, `packages/core/src/services/effect-runtime-session.ts`     |
| Change lifecycle ordering                       | `packages/app/src/services/application-runtime.ts`                                                                                                           |
| Change DI resolution                            | `packages/core/src/services/effect-di-container.ts`, `packages/core/src/services/effect-runtime-session.ts`, `packages/core/src/providers/plan-providers.ts` |
| Add an HTTP route                               | `packages/http/src/decorators`, `packages/http/src/events/request-lifecycle.ts`                                                                              |
| Add gRPC, CLI, WebSocket, or messaging handlers | The matching `packages/<pkg>/src/decorators` and events files.                                                                                               |
| Add middleware                                  | `packages/events/src/decorators/on-stage.ts`, `packages/events/src/decorators/use-middleware.ts`, `packages/events/src/events/configure-events.ts`           |
| Add an oxlint rule                              | `packages/oxlint-plugin/src/rules`, `packages/oxlint-plugin/src/plugins/plugin.ts`                                                                           |
| Change shared TypeScript or Oxlint profiles     | `packages/config`                                                                                                                                            |
| Change application startup or shutdown          | `packages/app/src/bootstrap`, `packages/app/src/services/application-runtime.ts`                                                                             |
| Understand dispatch                             | `packages/events/src/services/event-bus.ts`, `packages/events/src/events/prepare-event-bus.ts`                                                               |
| Understand metadata                             | `packages/core/src/metadata/declarations.ts`, `packages/core/src/services/metadata-registry.ts`                                                              |
| Benchmark something                             | `apps/benchmark`                                                                                                                                             |
