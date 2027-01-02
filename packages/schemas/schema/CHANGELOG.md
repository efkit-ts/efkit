# @efkit/schema

## 5.10.1

- fix(ui): answer action failures with their Respondable status (#187)

## 5.10.0

- feat(http): add application and module response headers (#186)

## 5.9.0

- feat(metric): add @efkit/metric handler metrics (#185)
- feat(ui): render a slot page over the page on screen (#184)
- feat(ui-platform-react): keep the last slot page in its node (#183)

## 5.8.0

- feat(ui-platform): add @Page head and keep scroll over slot pages (#182)

## 5.7.2

- fix(ui): hide unexpected server function failures (#181)

## 5.7.1

- fix(vite): wait for the dev app and hot-replace server components (#179)

## 5.7.0

- feat(ui-platform): add lang option for <html lang> on React, Ripple and Lit (#178)

## 5.6.0

- feat(ui-platform-react): compile React components of another extension (#177)

## 5.5.1

- fix(vite): keep the dev worker restartable after a failed start (#176)

## 5.5.0

- feat(config): add basic-modular architecture preset (#175)

## 5.4.1

- fix(upload): run one lifecycle with a files array (#174)

## 5.4.0

- feat(client-storage): add S3-compatible storage client (#173)

## 5.3.0

- feat(oxlint): warn on deep relative imports (#172)

## 5.2.2

- fix(ui): keep action refresh flag in the Effect context (#171)

## 5.2.1

- fix(ui-vite): import the router before augmenting it in route types (#170)

## 5.2.0

- docs(ui): keep Lit examples out of the abridged llms file (#169)
- feat(ui): add async stream hooks across renderers (#166)
- fix(ui-lit): consume the Effect environment in Lit controllers (#165)
- feat(ui): add Lit runtime and UI bindings (#164)

## 5.1.0

- feat(ui): add cross-tab UI message channel (#163)

## 5.0.5

- perf: optimize Ripple, UI runtime and HTTP dispatch (#162)

## 5.0.4

- docs(schema): document side-effect JIT entrypoint (#161)
- perf(ui): add SSR framework benchmark and optimize UI runtime (#160)

## 5.0.3

- fix(ui): rename the auth factory to createOidcClient (#159)

## 5.0.2

- fix(release): drop the npm command timeout (#157)
- fix(ui): register configured auth services (#158)

## 5.0.1

- fix(release): time-box npm commands instead of polling the registry (#156)

## 5.0.0

- fix(ui): flush router updates before teardown (#155)
- feat(ui)!: support multiple browser clients (#154)

## 4.0.0

- feat!: promote next to stable (#153)
- docs: show the social preview in the README (#138)

## 3.1.0

- feat(rpc-jsonrpc): serve JSON-RPC 2.0 with an OpenRPC document (#115)

## 3.0.0

- fix(ci): unblock stable release checks (#111)
- feat(release)!: prepare stable v3 (#110)
- docs: add the MIT license (#108)
- feat(docs): label the stable version menu by major and channel (#105)

## 2.0.1

- fix(docs): restore version links in legacy snapshots (#87)

## 2.0.0

- feat(docs): version alpha snapshots by major instead of next (#84)

## 1.0.2

- fix(ci): deploy documentation from a separate job (#76)
- fix(docs): assemble archives with the hydrated version selector (#75)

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
