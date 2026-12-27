# Documentation

> For agents and contributors. Kind: index.

Every document in this repository, what it holds, and when to reach it. The kinds are defined in
[GLOSSARY.md](../GLOSSARY.md).

## Entry documents

| Document                      | Kind               | Reach it when                                                         |
| ----------------------------- | ------------------ | --------------------------------------------------------------------- |
| [AGENTS.md](../AGENTS.md)     | rules              | Always loaded. Holds repository-wide rules and pointers into docs.    |
| [GLOSSARY.md](../GLOSSARY.md) | glossary           | Naming or reading a term of the domain or of the documentation.       |
| [README.md](../README.md)     | user documentation | Creating an application, using the CLI or finding user documentation. |

## Documents in docs/

| Document                                             | Kind         | Holds                                                                   | Reach it when                                                                  |
| ---------------------------------------------------- | ------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| [architecture.md](./architecture.md)                 | reference    | Design: model, pipeline, DI, scoped execution.                          | You need to know how or why the runtime works.                                 |
| [packages.md](./packages.md)                         | reference    | Package map: purpose, entrypoints, key files, exports, tests.           | You need the package or file that owns something.                              |
| [lifecycles.md](./lifecycles.md)                     | reference    | Stage tables per transport, middleware, error handlers and budgets.     | You touch transport, lifecycle or middleware code.                             |
| [module-authoring.md](./module-authoring.md)         | guide        | Authoring modules, capabilities, decorators and adapters.               | You add or change a module, capability, decorator or adapter.                  |
| [performance.md](./performance.md)                   | guide        | One performance change: profile, baseline, measure, record, compare.    | You change runtime code for speed.                                             |
| [performance/baseline.md](./performance/baseline.md) | reference    | HTTP benchmark sets, feature parity, baseline and current results.      | You need current results or to check candidate equivalence.                    |
| [performance/analysis.md](./performance/analysis.md) | reference    | Gap analysis, CPU profiles, optimization record and next hypotheses.    | You choose the next performance change.                                        |
| [performance/schema.md](./performance/schema.md)     | reference    | Schema decoding self-comparison: interpreter, JIT, AOT and mixed modes. | You change schema decoding or compiler integration.                            |
| [performance/ssr.md](./performance/ssr.md)           | reference    | Meaningful SSR frontend metrics and measurement protocol.               | You measure or optimize SSR rendering, streaming or hydration.                 |
| [performance/ui.md](./performance/ui.md)             | reference    | UI framework SSR comparison: feature parity, results and optimizations. | You compare Efkit UI with Next.js, React Router, Waku, TanStack Start or Vike. |
| [development.md](./development.md)                   | procedure    | Prerequisites, commands and tooling.                                    | You install, run, check or build.                                              |
| [releasing.md](./releasing.md)                       | procedure    | Release channels and steps.                                             | You prepare, cut or verify a release.                                          |
| [roadmap.md](./roadmap.md)                           | roadmap      | Open work, ordered by milestone.                                        | You pick what to build, or check whether something is planned.                 |
| [effect-adoption.md](./effect-adoption.md)           | decision log | Which Effect modules Efkit uses, rejects or has yet to decide on.       | You design a feature, add a package or upgrade Effect.                         |
| [agents/issue-tracker.md](./agents/issue-tracker.md) | reference    | Where issues live and how to work them.                                 | A skill reads or writes issues.                                                |
| [agents/triage-labels.md](./agents/triage-labels.md) | reference    | Triage label strings.                                                   | A skill applies a triage role.                                                 |
| [agents/domain.md](./agents/domain.md)               | reference    | How skills consume the glossary and ADRs.                               | A skill looks for domain vocabulary or decisions.                              |

## Where to look

| Task                                           | Start here                                                                                                                                                                  |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add or change a decorator                      | `packages/core/core/src/decorators`, `packages/core/utils/src/lib/apply-decorators.ts`                                                                                      |
| Add a provider binding                         | `packages/core/core/src/decorators/use-layer.ts`, `packages/core/core/src/services/effect-di-container.ts`, `packages/core/core/src/services/effect-runtime-session.ts`     |
| Change lifecycle ordering                      | `packages/core/app/src/services/application-runtime.ts`                                                                                                                     |
| Change DI resolution                           | `packages/core/core/src/services/effect-di-container.ts`, `packages/core/core/src/services/effect-runtime-session.ts`, `packages/core/core/src/providers/plan-providers.ts` |
| Add an HTTP route                              | `packages/http/http/src/decorators`, `packages/http/http/src/events/request-lifecycle.ts`                                                                                   |
| Add a UI page                                  | `packages/ui/ui-platform/src/decorators`, `packages/ui/ui-platform/src/services/render-page.ts`                                                                             |
| Change the React runtime                       | `packages/ui/ui-platform-react/src/services`, `packages/ui/ui-platform-react/src/client`                                                                                    |
| Change the router or the dialogs               | `packages/ui/ui/src`; their components for a runtime: `packages/ui/ui-react/src`, `packages/ui/ui-ripple/src`                                                               |
| Add a feature flag or an adapter               | `packages/extensions/feature/src/services/feature.ts`, `packages/extensions/feature/src/contracts/abstracts/feature-flag-adapter.ts`                                        |
| Add gRPC, CLI, WebSocket or messaging handlers | The matching `packages/<capability>/<pkg>/src/decorators` and events files.                                                                                                 |
| Add middleware                                 | `packages/core/event-bus/src/decorators/on-stage.ts`, `packages/core/events/src/decorators/use-middleware.ts`, `packages/core/events/src/events/configure-events.ts`        |
| Add an Oxlint rule                             | `packages/core/oxlint-plugin/src/rules`, `packages/core/oxlint-plugin/src/plugins/plugin.ts`                                                                                |
| Change shared TypeScript or Oxlint profiles    | `packages/core/config`                                                                                                                                                      |
| Change application startup or shutdown         | `packages/core/app/src/bootstrap`, `packages/core/app/src/services/application-runtime.ts`                                                                                  |
| Understand dispatch                            | `packages/core/event-bus/src/services/event-bus.ts`, `packages/core/event-bus/src/events/create-bus.ts`, `packages/core/event-bus/src/events/build-event-bus.ts`            |
| Understand metadata                            | `packages/core/core/src/metadata/declarations.ts`, `packages/core/core/src/services/metadata-registry.ts`                                                                   |
| Benchmark something                            | `apps/benchmark`                                                                                                                                                            |
