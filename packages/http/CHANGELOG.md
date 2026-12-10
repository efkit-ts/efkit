# @efkit/http

## 2.0.0-alpha.2

- fix(docs): keep the site square except shadcn components (#78)
- fix(docs): give each extension package its own sidebar page (#77)

## 2.0.0-alpha.1

- fix(docs): serve a page without the version selector as built (#74)

## 2.0.0-alpha.0

- feat!: milestone 3 (configuration adapter, CloudEvents, unique modules, extensions, docs UI) (#71)

## 1.1.0-alpha.0

- feat: add typed event dispatch and string utilities (#60)
- fix(ci): wait for npm registry propagation (#48)
- fix(ci): restore npm token publishing (#47)
- docs: remove CI/CD redesign roadmap (#45)
- feat: automate releases and version documentation (#40)
- docs(releasing): the docs site deploys on its own, not with a release
- fix(docs): serve the site from its GitHub Pages sub-path, and deploy it on its own
- docs(releasing): walk through a release step by step

## 1.0.1

- fix(ci): wait for npm registry propagation (#48)

## 1.0.0

- fix(ci): restore npm token publishing (#47)
- docs: remove CI/CD redesign roadmap (#45)
- feat: automate releases and version documentation (#40)
- docs(releasing): the docs site deploys on its own, not with a release
- fix(docs): serve the site from its GitHub Pages sub-path, and deploy it on its own
- docs(releasing): walk through a release step by step

## 1.0.0-alpha.0

### Minor Changes

- e24052f: BREAKING: entrypoints export only what an application, adapter or sibling package uses.

  - `@efkit/app` no longer re-exports `ConfigService`, `LoggingService`, `SettingsService`, `ModuleInfo`, `ModuleContext` and `ApplicationSettings`. Import them from `@efkit/core`.
  - `@efkit/core` removes `isConfigurable` and the `Injected` type. `@efkit/core/runtime` removes `snapshotModuleOptions` and `traceEffect`.
  - `@efkit/events` removes the unused `EventMiddleware` type.
  - `@efkit/http` removes `HttpSseMiddleware`, which `@Sse` attaches itself.
  - `@efkit/rpc` removes `listenHttp`, `schemaCall` and the `RpcSchema` type.
  - `@efkit/schema` removes `parsePayload`; `decode` is the public decoder.
  - `@efkit/schema-cli` removes `GeneratedFile`, `SchemaGenerator` and `SchemaType`.
  - `@efkit/cache` and `@efkit/compiler` stop exporting one internal type each. `@efkit/tasks-agenda` and `@efkit/tasks-bullmq` stop re-exporting `JsonRegistry` and `TaskAdapter`.

  `@efkit/config/ts-config.json` now reports unreachable code as errors (`allowUnreachableCode: false`).

### Patch Changes

- 70260c0: Add scoped file storage and client-streaming gRPC. Replace `GrpcMethod.unary`
  with `stream`; unary methods default to `false`.
- Updated dependencies [70260c0]
- Updated dependencies [e24052f]
  - @efkit/file-storage@1.0.0-alpha.0
  - @efkit/core@1.0.0-alpha.0
  - @efkit/events@1.0.0-alpha.0
