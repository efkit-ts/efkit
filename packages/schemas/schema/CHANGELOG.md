# @efkit/schema

## 3.2.0-alpha.15

- feat(ui)!: unify UI services and add WebSocket and EventSource (#151)

## 3.2.0-alpha.14

- feat(ui)!: add UI feature suite, event bus and API clients (#149)
- refactor(ui)!: remove Effect Atom from UI packages (#148)
- perf(docs): narrow per-entry TypeDoc projects (#146)

## 3.2.0-alpha.12

- fix!: resolve SonarQube findings across the workspace (#144)

## 3.2.0-alpha.11

- feat(ui)!: add React as a second runtime for Efkit UI (#143)

## 3.2.0-alpha.10

- fix(ui): fix the Effect.tryPromise catch smell at its cause (#142)

## 3.2.0-alpha.9

- fix(ui): close a slot page without a request, and keep the example's .tsrx files type-checked (#140)

## 3.2.0-alpha.8

- feat(ui)!: mount pages as handlers of their modules, and dispatch actions from components (#137)

## 3.2.0-alpha.7

- feat(ui)!: payload endpoint, validators, cancel, refresh, prefetch, and one-object href (#136)

## 3.2.0-alpha.6

- feat(ui)!: name slots, render a page as a slot, and keep what a navigation did not change (#135)

## 3.2.0-alpha.5

- feat(ui)!: load less on a navigation, and scope what a layout is given (#134)

## 3.2.0-alpha.4

- feat(ui): add typed routing and Ripple tooling (#133)

## 3.2.0-alpha.3

- fix(docs): find a tagged package's manifest by its name, not its folder (#132)
- feat(ui): typed router, import aliases, assets and src/shared for Efkit UI (#131)
- feat(ui): run and build UI applications with @efkit/vite (#129)
- docs(site): publish llms.txt for language models (#130)
- docs(ui): write the Efkit UI guide (#127)

## 3.2.0-alpha.2

- feat(docs): list a later alpha beside the latest stable in the version selector (#120)

## 3.2.0-alpha.1

- docs(roadmap): clear the Efkit UI and JSON-RPC items (#119)
- docs(ui): add the Efkit UI plan and Ripple proof of concept (#116)
- feat(rpc-jsonrpc): serve JSON-RPC 2.0 with an OpenRPC document (#115)
- fix(ci): unblock stable release checks (#111)
- feat(release)!: prepare stable v3 (#110)
- docs: add the MIT license (#108)
- feat(docs): label the stable version menu by major and channel (#105)
- fix(docs): restore version links in legacy snapshots (#87)
- feat(docs): version alpha snapshots by major instead of next (#84)
- fix(ci): deploy documentation from a separate job (#76)
- fix(docs): assemble archives with the hydrated version selector (#75)

## 3.0.0-alpha.0

- refactor(mikro-orm)!: scope repositories by module (#109)
- feat(docs): label the version selector by major and channel (#103)
- docs(effect-adoption): leave out modules missing from the installed Effect (#104)
- refactor(renderer-jsx)!: name a CSS file in UseEmailRenderer (#107)
- feat(feature): add feature flags with database, LaunchDarkly and Unleash adapters (#101)
- feat(renderer-jsx)!: render Kita JSX and email documents (#99)
- refactor(state-machine)!: register one machine per decorator (#97)
- refactor(client-mailer)!: send through a configured Nodemailer transport (#96)
- docs(roadmap): plan milestones 4 to 6 (#94)
- docs(roadmap): remove thumbnail generator (#92)
- refactor(storage)!: rename the file storage package and classes (#91)
- docs(site): expand the extension guides and render architecture (#88)

## 1.0.0-alpha.0

### Minor Changes

- 6b27daf: BREAKING: `@efkit/rpc-trpc` replaces `TrpcProcedure({ name, type, input, output })` with `Procedure(name, type)`. Declare a procedure's schemas with the new `Payload` and `Response` decorators from `@efkit/schema/trpc`; `TrpcProcedure.declaration` is now `trpcDeclarations.procedure`.

  BREAKING: `@efkit/rpc-grpc` removes `doc` from `GrpcMethod`. Document an RPC with `Operation` from `@efkit/schema`; its `summary` and `description` become the RPC comment in the exported proto.

- 579e851: BREAKING: `@efkit/cli` removes the `Doc` decorator. Document a command with `Operation` from `@efkit/schema`; its help shows the operation's `description` or, when absent, its `summary`.

  BREAKING: `Operation` in `@efkit/schema` accepts only the OpenAPI operation fields that do not define the operation's type: `tags`, `summary`, `description`, `externalDocs`, `operationId`, `deprecated`, `security`, `servers` and `x-*` extensions. `parameters`, `requestBody`, `responses` and `callbacks` are no longer accepted.

  `@efkit/schema-cli` merges the declared operation metadata into HTTP and tRPC OpenAPI operations and keeps a declared `operationId`. tRPC OpenAPI operations and AsyncAPI operations now carry the declared `summary` and `description`.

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
- Updated dependencies [6b27daf]
- Updated dependencies [70260c0]
- Updated dependencies [579e851]
- Updated dependencies [e24052f]
  - @efkit/rpc-grpc@1.0.0-alpha.0
  - @efkit/rpc-trpc@1.0.0-alpha.0
  - @efkit/http@1.0.0-alpha.0
  - @efkit/cli@1.0.0-alpha.0
  - @efkit/core@1.0.0-alpha.0
  - @efkit/events@1.0.0-alpha.0
  - @efkit/messaging@1.0.0-alpha.0
  - @efkit/messaging-ws@1.0.0-alpha.0
  - @efkit/tasks@1.0.0-alpha.0
