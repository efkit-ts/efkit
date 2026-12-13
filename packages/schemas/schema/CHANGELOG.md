# @efkit/schema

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
