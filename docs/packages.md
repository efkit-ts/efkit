# Packages

> For contributors looking for the package or file that owns something. Kind: reference.

One entry per workspace package and application. Each entry has the same fields: `Purpose`, `Band`, `Entrypoints`, `Key files`, `Exports` and `Tests`. Packages are titled by name and applications by directory. `Exports` names what an application imports from each entrypoint; the full list is in the entrypoint's own file. The bands are described in [architecture.md](./architecture.md#package-layers). Terms follow [GLOSSARY.md](../GLOSSARY.md).

## @efkit/utils

Purpose: framework-free typed tokens, decorator composition and target resolution, and shared types. It has no Efkit, Effect, or Node runtime dependency.

Band: Foundations

Entrypoints: `.`.

Key files:

- `packages/utils/src/index.ts` exports the public surface.
- `packages/utils/src/lib/create-token.ts` creates typed Symbol tokens.
- `packages/utils/src/lib/apply-decorators.ts` applies decorators left to right.
- `packages/utils/src/lib/resolve-decorator-target.ts` resolves class and method targets.

Exports: `applyDecorators`, `createToken`, `resolveDecoratorTarget`, and the decorator and token types.

Tests: no test files.

## @efkit/core

Purpose: module composition, DI, metadata, resource scopes, and isolated lifecycles. Core is the mechanism layer that capability packages build on.

Band: Foundations

Entrypoints: `.`, `./contracts`, `./extension`, `./runtime`.

Key files:

- `packages/core/src/decorators/module.ts` declares `@Module`.
- `packages/core/src/decorators/use-module.ts` and `packages/core/src/decorators/use-layer.ts` declare composition and providers.
- `packages/core/src/metadata/declarations.ts` owns declaration storage and revision snapshots, and `packages/core/src/services/metadata-registry.ts` is the per-application registry.
- `packages/core/src/services/effect-di-container.ts` is the `DIContainer` the runtime attaches, and `packages/core/src/services/effect-runtime-session.ts` holds and resolves its bindings.
- `packages/core/src/services/effect-runtime-resources.ts` plans and acquires providers in the application scope.
- `packages/core/src/services/effect-operation-scope.ts` is the default `OperationScope`, the boundary of a request-provider operation.
- `packages/core/src/services/effect-lifecycle-runner.ts` and `packages/core/src/services/lifecycle-store.ts` own isolated execution.
- `packages/core/src/runtime/create-module-runtime.ts`, `packages/core/src/runtime/compile-lifecycle.ts`, and `packages/core/src/runtime/run-lifecycle.ts` own composition and execution.
- `packages/core/src/runtime/invoke.ts` normalizes hook and handler results.
- `packages/core/src/runtime/service-key.ts` exports `serviceKey`, and `packages/core/src/runtime/service-bindings.ts` holds the class services bound to Efkit-constructed instances.
- `packages/core/src/providers/create-provider-plan.ts` reads method bindings and `serviceKey` facts and binds their values when a class is constructed.
- `packages/core/src/provider.module.ts` collects provider declarations.

Exports: from `.`: `Module`, `UseModule`, `UseLayer`, `ProviderModule`, `ModuleInfo`, `ConfigService` (`SettingsService`), `DIContainer`, `OperationScope`, `ModuleEffectContext`, `MetadataRegistry`, `SetMetadata`, `GetMetadata`, `invoke`, `serviceKey`, `createModuleRuntime` (`createModuleCoordinator`), `runLifecycle`, `moduleLayer`, `CurrentLifecycle`, `LoggingService`, `ApplicationConfig`, and the core types. `./extension` adds `metadata`, `createDecorator`, `lazy`, `resolveAdapter`, `BackgroundWork`, `ApplicationReadiness` and the adapter types. `./runtime` adds `snapshotConfig`, `inspectModuleGraph`, `prepareTrace` and `CurrentLifecycleContext`. `./contracts` holds the abstract contracts and their types.

Tests: `packages/core/test`.

## @efkit/app

Purpose: scoped Effect application creation and startup and shutdown policy.

Band: Host

Entrypoints: `.`.

Key files:

- `packages/app/src/bootstrap/prepare-application.ts` snapshots the declarations and settings and creates the runtime.
- `packages/app/src/bootstrap/create-application.ts` builds the complete application program.
- `packages/app/src/services/application-runtime.ts` owns application state and lifecycle execution.

Exports: from `.`: `createApplication`, `ApplicationConfig`, and the `ApplicationOptions` type.

Tests: `packages/app/test`.

## @efkit/events

Purpose: event handlers, method-stage middleware, and event lifecycle definitions. It is the dispatch engine that transports share.

Band: Capabilities

Entrypoints: `.`, `./chain`.

Key files:

- `packages/events/src/services/event-bus.ts` owns dispatch.
- `packages/events/src/event.module.ts` registers handlers and lifecycles.
- `packages/events/src/services/dispatcher.ts` wraps the bus for typed, schema-validated local dispatch.
- `packages/events/src/events/configure-events.ts` builds the bus plan.
- `packages/events/src/events/route-descriptors.ts` selects the middleware hooks of each handler's stages.
- `packages/events/src/events/prepare-event-bus.ts` is the parameterized seam for isolated tests.
- `packages/events/src/events/message-lifecycle.ts` is the generic message lifecycle.
- `packages/events/src/decorators/on.ts`, `packages/events/src/decorators/on-stage.ts`, `packages/events/src/decorators/use-middleware.ts`, and `packages/events/src/decorators/on-error.ts` declare dispatch and middleware.

Exports: `EventBus` (`EventDispatcher`), `Dispatcher`, `DispatcherLifecycle`, `UseDispatcher`, `EventModule`, `MessageLifecycle`, `On`, `OnError`, `OnStage`, `Middleware`, `UseEvents`, `UseMiddleware`, `EventPriority`, `EventTimeoutError`, `eventMetadata`, `eventName`, `eventRoutingKey`, `patternGroup`, `parseEventPattern`, the `EventStore` and `DispatchState` type aliases, and the event types. `./chain` exports `createChainHandler`.

Tests: `packages/events/test`.

## @efkit/compiler

Purpose: tsrs `serviceKey` analysis, generated class facts, and TypeScript emission through a tsdown or Rolldown plugin.

Band: Tooling

Entrypoints: `.`.

Key files:

- `packages/compiler/src/compiler/efkit-compiler.ts` wraps the plugin.
- `packages/compiler/src/compiler/tsrs-analyzer.ts` resolves the canonical `serviceKey` export of `@efkit/core` and analyzes class methods.
- `packages/compiler/src/compiler/service-access.ts` finds the `serviceKey` calls, tokens and receiver edits of each class's instance methods.
- `packages/compiler/src/compiler/injection-plugin.ts` and `packages/compiler/src/compiler/injection-edits.ts` generate wiring.
- `packages/compiler/src/compiler/tsrs-transform.ts` lowers TypeScript and decorators without service-key analysis; `tsdown.config.ts` and `vitest.config.ts` use it alone.

Exports: `efkitCompiler`, `tsrsTransform`, and the `CompilerOptions` type.

Tests: `packages/compiler/test`.

## @efkit/oxlint-plugin

Purpose: export structure and clean-architecture boundary enforcement.

Band: Tooling

Entrypoints: `.`.

Key files:

- `packages/oxlint-plugin/src/plugins/plugin.ts` registers the rules.
- `packages/oxlint-plugin/src/rules/architecture.ts`, `packages/oxlint-plugin/src/rules/clean-architecture.ts`, `packages/oxlint-plugin/src/rules/folder-convention.ts`, and `packages/oxlint-plugin/src/rules/one-export-per-file.ts` implement the rules.
- `packages/oxlint-plugin/src/architecture/define-architecture.ts`, `packages/oxlint-plugin/src/architecture/check-dependency.ts`, and `packages/oxlint-plugin/src/architecture/resolve-import.ts` implement the policy engine.
- `packages/oxlint-plugin/src/contracts/consts/policy-schema.ts` declares the policy schema.

Exports: the default plugin, `defineArchitecture`, and the policy types.

Tests: `packages/oxlint-plugin/test`.

## @efkit/config

Purpose: development-only TypeScript and Oxlint profiles for packages, applications, and tooling.

Band: Tooling

Entrypoints: `./architecture`, `./ts-config.json`, `./ts-config.module.json`, `./ts-config.app.json`, `./ts-config.tooling.json`, `./oxlint`, `./oxlint/base`, `./oxlint/module`, `./oxlint/package`, `./oxlint/app`, `./oxlint/tooling`.

Key files:

- `packages/config/package.json` declares the exports.
- `packages/config/ts-config.json`, `packages/config/ts-config.module.json`, `packages/config/ts-config.app.json`, and `packages/config/ts-config.tooling.json` are the TypeScript profiles.
- `packages/config/oxlint.js`, `packages/config/oxlint.module.js`, `packages/config/oxlint.app.js`, and `packages/config/oxlint.tooling.js` are the Oxlint presets.
- `packages/config/architecture.js` and `packages/config/architecture-package.js`, `packages/config/architecture-boundaries.js`, `packages/config/architecture-modules.js`, `packages/config/architecture-app.js` hold Efkit architecture presets.

Exports: `./architecture` exports the functions `packageArchitecture`, `appBoundaries`, `cleanModules` and `appArchitecture`. Each `./oxlint` entrypoint has a default export, the Oxlint config. The `./ts-config*.json` entrypoints are JSON profiles.

Tests: `packages/config/test`.

## @efkit/http

Purpose: transport-independent HTTP module and class route decorators over event dispatch.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/http/src/http.module.ts` registers HTTP handlers.
- `packages/http/src/features/plan-http.ts` and `packages/http/src/features/serve-http.ts` plan the routes in init and serve them in start.
- `packages/http/src/events/request-lifecycle.ts` declares `HttpRequestLifecycle`.
- `packages/http/src/events/request.module.ts` and `packages/http/src/events/dispatch-request.ts` prepare and run route dispatches.
- `packages/http/src/decorators/use-http.ts`, `packages/http/src/decorators/get.ts`, and the other method decorators declare routes.
- `packages/http/src/routing/register-handlers.ts` registers declared routes on Effect's `HttpRouter`.
- `packages/http/src/middleware/payload.ts` and `packages/http/src/middleware/response.ts` implement boundary middleware.

Exports: `HttpModule`, `HttpRequestLifecycle` (`RequestLifecycle`), `UseHttp`, `OnHttpError`, the HTTP method decorators (`Get`, `Post`, `Put`, `Patch`, `Delete`, `Head`, `Options`, `Trace`), `Query`, `Sse`, `FetchHandler`, `registeredRoutes`, `HttpCsrfMiddleware`, `HttpJwtBearerMiddleware`, `HttpPayloadMiddleware`, `HttpResponseMiddleware`, `HttpMiddlewareId`, `MultipartUploads`, `RecordExports`, `RecordImports`, `RecordImportRejected`, body parsers, upload contracts, `FileStorage` and `UploadStorage` re-exported from `@efkit/file-storage`, and the HTTP types.

Tests: `packages/http/test`.

## @efkit/rest

Purpose: schema-backed REST resource decorators over `UseHttp`. Install
`@efkit/rest` alongside `@efkit/core`, `@efkit/events`, `@efkit/http`,
`@efkit/schema`, and `effect`.

`Resource(schema, "person")` uses `/person` and `/person/{person_id}`.
With `{ name: "person", plural: "people" }`, only the collection path changes.
The name uses letters, digits, and underscores because it also names the ID
parameter. Supply `idSchema` to decode IDs as something other than strings.
Child routes use each ancestor's collection name and ID, and validate every
ID before the handler runs. Repeated parameter names are rejected.

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import {
  BusinessErrorHandler,
  CreateQueryPayload,
  ReadMany,
  Resource,
  Result,
  type ReadManyContext,
} from "@efkit/rest";
import { Schema } from "effect";

const Hotel = Resource(Schema.Struct({ id: Schema.Number }), {
  name: "hotel",
  plural: "hotels",
  idSchema: Schema.FiniteFromString,
});
const Room = Resource(Schema.Struct({ id: Schema.String, name: Schema.String }), {
  name: "room",
  plural: "rooms",
  parent: Hotel,
});
const Query = CreateQueryPayload(Schema.Struct({ role: Schema.Array(Schema.String) }));

@ReadMany(Room, Query)
class ListRooms {
  handle({ payload }: ReadManyContext<typeof Room, typeof Query>) {
    const hotelId = payload.path.hotel_id; // number
    return Result.multiple([{ id: "1", name: `Room at hotel ${hotelId}` }], 1);
  }
}

@Module()
@UseHttp({ handlers: [ListRooms], errorHandlers: [BusinessErrorHandler] })
class RoomsModule {}
```

| Decorator               | Method and path for `Room`                 | Extra payload  | Success |
| ----------------------- | ------------------------------------------ | -------------- | ------- |
| `ReadOne(Room)`         | `GET /hotels/{hotel_id}/room/{room_id}`    | —              | `200`   |
| `ReadMany(Room, Query)` | `GET /hotels/{hotel_id}/rooms`             | Optional query | `200`   |
| `Create(Room, Body)`    | `POST /hotels/{hotel_id}/rooms`            | Body           | `201`   |
| `Update(Room, Body)`    | `PUT /hotels/{hotel_id}/room/{room_id}`    | Body           | `200`   |
| `Delete(Room)`          | `DELETE /hotels/{hotel_id}/room/{room_id}` | —              | `204`   |

Each decorator has a corresponding `*Context` and `*Result` type. Single
resource handlers return `Result.single(data)`; lists return
`Result.multiple(data, total?)`, where `total` counts all matches, not just the
current page. The default JSON envelope contains `data`. `Result.empty()` is
for `Delete` and produces no response body.

`CreateQueryPayload` decodes repeated values such as
`filter[role]=admin&filter[role]=editor` into an array; `filter[role][]=admin`
also works for a single array element. Bracketed keys support at most eight
levels. Invalid encoding or conflicting key shapes fail validation.
`page[index]=1&page[size]=10` decodes into `paging: { index: 1, size: 10 }`;
both values must be positive integers. `sort=-age,name` becomes
`sort: ["-age", "name"]`. These inputs produce `metadata.pageIndex`,
`metadata.pageSize`, and `metadata.orderBy: { age: "DESC", name: "ASC" }` in
the response. The response includes `metadata.total` only for paged results
with a supplied total. Sorting can also appear without pagination. If neither
is requested, `metadata` is omitted. A custom `ReadMany` query schema is
decoded normally and does not add response metadata.

Applications can explicitly register `BusinessErrorHandler` in `errorHandlers`.
It matches `new BusinessError({ code, details? })` and returns status `422`
with `{ error: { name: "BusinessError", code, details? } }`. Other failures
continue through ordinary HTTP error handling.

A native `HttpServerResponse` passes through unchanged. To declare a custom
wire schema or use only native responses, pass `{ response: false }` as the
decorator's final options argument (after `undefined` for `ReadMany` without a
query). Add your own `@Response` if needed. Headless OpenAPI reads these same
route, payload and response declarations.

Tests: `packages/rest/test`.

## @efkit/file-storage

Purpose: scoped streaming storage and a local filesystem implementation.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/file-storage/src/contracts/abstracts/upload-storage.ts` declares the `UploadStorage` contract.
- `packages/file-storage/src/services/file-storage.ts` implements it for a local directory.

Exports: `UploadStorage` and `FileStorage`. HTTP re-exports both.

Tests: `packages/file-storage/test` and `packages/http/test/upload.test.ts`.

## @efkit/health

Purpose: named service health reports, HTTP liveness, and readiness with an application-local registry.

Band: Capabilities

Entrypoints: `.`. See the [health README](../packages/health/README.md).

Key files:

- `packages/health/src/health.module.ts` merges the registrations and provides the registry, probes and controller.
- `packages/health/src/decorators/use-health.ts` and `packages/health/src/decorators/use-health-service.ts` declare the shorthands.
- `packages/health/src/planning/service-checks.ts` plans one check per registered service.
- `packages/health/src/services/health-registry.ts`, `packages/health/src/services/health-controller.ts`, and `packages/health/src/services/health-report.ts` hold the registry, the controller and the report.

Exports: `UseHealth`, `UseHealthService`, `HealthService`, `HealthController`, `HealthModule`, `HealthRegistry`, `HealthOptions`, `HealthProbes`, and the health report, probe, and options types.

Tests: `packages/health/test`.

## @efkit/docs-openapi

Purpose: serve an application composition's OpenAPI document through an HTTP handler.

Band: Capabilities

Entrypoints: `.`. See the [docs-openapi README](../packages/docs-openapi/README.md).

Key files:

- `packages/docs-openapi/src/decorators/use-open-api.ts` registers the handler and caches serialized documents.

Exports: `UseOpenApi` and `UseOpenApiOptions`.

Tests: `packages/docs-openapi/test`.

## @efkit/http-uws

Purpose: experimental uWebSockets.js replacement for `NodeHttpServer`; it provides Effect's `HttpServer` without Efkit packages.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/http-uws/src/server/layer.ts` builds the transport Layer.
- `packages/http-uws/src/server/make-handler.ts` runs the served Effect HTTP application for each uWS request.
- `packages/http-uws/src/server/server-request.ts`, `packages/http-uws/src/server/request-body.ts`, `packages/http-uws/src/server/response-head.ts`, and `packages/http-uws/src/server/write-response.ts` own the request and response boundary.
- `packages/http-uws/src/server/websocket.ts` owns WebSocket upgrades.

Exports: `layer` and the `ServerOptions` type.

Tests: `packages/http-uws/test` (standalone transport) and `apps/example-uws/test` (Efkit integration).

## @efkit/client

Purpose: injectable outbound facades. `UseClient` registers a client definition or an adapter under a token and, with `middleware`, runs each call through `ClientLifecycle`. The messaging publishing abstractions live here.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/client/src/decorators/use-client.ts` declares `UseClient`.
- `packages/client/src/events/client-lifecycle.ts` declares `ClientLifecycle`, and `packages/client/src/events/client-call-handler.ts` is the call handler each registration subclasses.
- `packages/client/src/services/client-call.ts` binds a registration's calls to its handler, `packages/client/src/services/messaging-client.ts` builds the standard outbound facade, and `packages/client/src/services/intercept-messaging-client.ts` routes publications through the call lifecycle.

Exports: `UseClient`, `ClientLifecycle`, `JsonMessageCodec`, `messagingClient`, `interceptMessagingClient`, and the client and messaging types.

Tests: `packages/client/test`.

## @efkit/client-fetch

Purpose: outbound HTTP client: Effect's `HttpClient` over `fetch`, and a `fetchApi` client typed by an OpenAPI `Paths` type.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/client-fetch/src/services/fetch-client.ts` builds the `HttpClient`; `packages/client-fetch/src/services/fetch-api.ts` and `packages/client-fetch/src/api/make-api.ts` build the typed client over it.
- `packages/client-fetch/src/codegen/generate-api-paths.ts` writes the `Paths` TypeScript of an OpenAPI document.
- `packages/client-fetch/src/middleware/oidc-auth.ts`, `packages/client-fetch/src/middleware/static-auth.ts`, and `packages/client-fetch/src/middleware/token-endpoint-auth.ts` are the auth middleware; `packages/client-fetch/src/auth/` holds their token handling.

Exports: `fetchClient`, `fetchApi`, `generateApiPaths`, `ApiError`, `OidcAuthMiddleware`, `StaticAuthMiddleware`, `TokenEndpointAuthMiddleware`, and the API and auth types.

Tests: `packages/client-fetch/test`.

## @efkit/client-grpc

Purpose: outbound unary gRPC client over `@grpc/grpc-js`, built on a generated client class.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/client-grpc/src/services/grpc-client.ts` builds the client definition.
- `packages/client-grpc/src/types/grpc.ts` declares the types.

Exports: `grpcClient` and the gRPC client types.

Tests: `packages/client-grpc/test`.

## @efkit/client-kafka

Purpose: the publishing side of Kafka. It never opens a consumer.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/client-kafka/src/services/kafka-client.ts` builds the publish-only adapter definition.
- `packages/client-kafka/src/services/kafka-client-adapter.ts` is the adapter that `@efkit/messaging-kafka` builds on.

Exports: `kafkaClient`, `KafkaClientAdapter`, and the Kafka client types.

Tests: `packages/client-kafka/test`.

## @efkit/client-mailer

Purpose: outbound SMTP delivery of subject/body drafts with Nodemailer.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/client-mailer/src/services/smtp-mailer.ts` creates the scoped SMTP adapter.
- `packages/client-mailer/src/types/mailer.ts` declares draft, recipient and result types.

Exports: `smtpMailer` and the mailer types.

Tests: `packages/client-mailer/test`.

## @efkit/messaging-ws

Purpose: native WebSocket connection handlers over Effect HTTP and sockets.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging-ws/src/decorators/use-ws.ts` declares WebSocket handlers.
- `packages/messaging-ws/src/events/dispatch-connection.ts` and `packages/messaging-ws/src/events/prepare-frame-dispatch.ts` own frame admission.
- `packages/messaging-ws/src/codecs/json.ts` and `packages/messaging-ws/src/codecs/plaintext.ts` decode and encode frames.
- `packages/messaging-ws/src/middleware/envelope.ts` and `packages/messaging-ws/src/middleware/ids.ts` own the envelope attachment.

Exports: `UseWS`, `ws`, `WsAdapter`, `WsMiddlewareId`, `PlaintextCodec`, `JsonCodec`, `On` re-exported from `@efkit/events`, `OnMessage` re-exported from `@efkit/messaging`, and the WebSocket types.

Tests: `packages/messaging-ws/test`.

## @efkit/rpc

Purpose: protocol-neutral RPC registration. `UseRpc` serves handlers through an `RpcAdapter`; registrations that select the same adapter token share one adapter and listener.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc/src/decorators/use-rpc.ts` declares `UseRpc`.
- `packages/rpc/src/rpc.module.ts` groups registrations by adapter and starts each adapter's `serve`.
- `packages/rpc/src/events/lifecycle.ts` declares `RpcLifecycle`.
- `packages/rpc/src/services/server-provider.ts` builds a server adapter's provider, and `packages/rpc/src/services/host-calls.ts` runs calls that arrive from host callbacks.

Exports: `UseRpc`, `RpcModule`, `RpcLifecycle`, `rpcDeclarations`, `HostCalls`, `serverProvider`, and the RPC types.

Tests: `packages/rpc/test`.

## @efkit/rpc-grpc

Purpose: code-first unary and client-streaming gRPC handlers and protobuf export. `grpcServer()` returns an `RpcAdapterDefinition` for `UseRpc`; `UseGrpc` is the shorthand. Descriptors and wire codecs come from Effect's `effect/protobuf` (`ProtobufDescriptor`, `ProtobufDescriptorProto`, `ProtobufMessage`). `compilePlan` returns each RPC's `output` as a `ProtobufDescriptor.MessageDescriptor`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc-grpc/src/decorators/unary.ts`, `packages/rpc-grpc/src/decorators/stream.ts`, and `packages/rpc-grpc/src/decorators/use-grpc.ts` declare methods and the shorthand.
- `packages/rpc-grpc/src/services/grpc-server.ts` builds the adapter definition and `packages/rpc-grpc/src/services/grpc-adapter.ts` is the adapter.
- `packages/rpc-grpc/src/services/serve.ts`, `packages/rpc-grpc/src/services/unary-call.ts`, and `packages/rpc-grpc/src/services/stream-call.ts` own the listener and calls, with `packages/rpc-grpc/src/protobuf/encode-response.ts` encoding replies.
- `packages/rpc-grpc/src/protobuf/compile-plan.ts` resolves the plan and reads each RPC's `@Operation` documentation, `packages/rpc-grpc/src/protobuf/emit-proto.ts` emits each package's text and `FileDescriptorProto` from the same declarations, and `packages/rpc-grpc/src/protobuf/define-message.ts` validates message declarations.

Exports: `GrpcAdapter`, `grpcServer`, `UseGrpc`, `compilePlan`, `Unary`, `Stream`, `GrpcMiddlewareId`, `GrpcPayloadMiddleware`, `grpcDeclarations`, `defineMessage`, and the gRPC types.

Tests: no dedicated test directory.

## @efkit/renderer

Purpose: renderer contract and adapter registration.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/renderer/src/types/renderer.ts` declares the renderer contract.
- `packages/renderer/src/decorators/use-renderer.ts` registers a selected adapter.

Exports: `UseRenderer`, `Renderer`, and `UseRendererOptions`.

Tests: `packages/renderer-react/test`.

## @efkit/renderer-react

Purpose: React server HTML rendering with optional DOMPurify sanitization.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/renderer-react/src/services/react-renderer.ts` renders and optionally sanitizes HTML.
- `packages/renderer-react/src/services/react-adapter.ts` builds the adapter definition.
- `packages/renderer-react/src/decorators/use-react-renderer.ts` registers a configured service.

Exports: `ReactRenderer`, `reactRenderer`, `UseReactRenderer`, and `ReactRendererOptions`.

Tests: `packages/renderer-react/test`.

## @efkit/graphql

Purpose: GraphQL operation declarations, schema compilation from those declarations, and RPC lifecycle dispatch against a prebuilt schema.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql/src/decorators/graphql-operation.ts`, `packages/graphql/src/decorators/query.ts`, `packages/graphql/src/decorators/payload.ts`, and `packages/graphql/src/decorators/response.ts` declare operations.
- `packages/graphql/src/decorators/use-graphql.ts` registers handlers through RPC.
- `packages/graphql/src/services/compile-schema.ts` compiles the declared schemas into a GraphQL document.
- `packages/graphql/src/services/bind-schema.ts` binds schema fields to event dispatch.

Exports: `GraphqlOperation`, `Query`, `Payload`, `Response`, `UseGraphql`, `compileGraphqlSchema`, and GraphQL context types.

Tests: `packages/graphql/test`.

## @efkit/graphql-yoga

Purpose: scoped GraphQL Yoga RPC adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql-yoga/src/services/yoga.ts` builds the adapter definition.
- `packages/graphql-yoga/src/services/yoga-adapter.ts` is the adapter.

Exports: `yoga`, `YogaAdapter`, and `YogaOptions`.

Tests: `packages/graphql-yoga/test`.

## @efkit/graphql-apollo

Purpose: scoped Apollo Server RPC adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/graphql-apollo/src/services/apollo.ts` builds the adapter definition.
- `packages/graphql-apollo/src/services/apollo-adapter.ts` is the adapter.

Exports: `apollo`, `ApolloAdapter`, and `ApolloOptions`.

Tests: `packages/graphql-yoga/test`.

## @efkit/rpc-trpc

Purpose: tRPC query and mutation handlers served through an Effect HTTP server.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rpc-trpc/src/decorators/procedure.ts` declares `Procedure`, `packages/rpc-trpc/src/metadata/declarations.ts` holds the procedure, payload and response declaration tokens, and `packages/rpc-trpc/src/decorators/use-trpc.ts` is the shorthand for `UseRpc` with `trpcServer`.
- `packages/rpc-trpc/src/services/trpc-server.ts` builds the adapter definition and `packages/rpc-trpc/src/services/trpc-adapter.ts` is the adapter.
- `packages/rpc-trpc/src/services/trpc-methods.ts` lists the declared procedures, `packages/rpc-trpc/src/services/trpc-call.ts` builds one method's dispatch, and `packages/rpc-trpc/src/services/trpc-http-handlers.ts` builds the HTTP handlers that route requests to the adapter.

Exports: `UseTrpc`, `Procedure`, `TrpcAdapter`, `trpcServer`, `trpcMethods`, `trpcDeclarations`, and the tRPC types.

Tests: `packages/rpc-trpc/test`.

## @efkit/cli

Purpose: decorated commands with schema-backed flags and scoped event dispatch.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/cli/src/cli.module.ts` registers commands.
- `packages/cli/src/decorators/command.ts` and `packages/cli/src/decorators/use-cli.ts` declare commands.
- `packages/cli/src/events/invocation-lifecycle.ts` and `packages/cli/src/events/command-lifecycle.ts` declare the two lifecycles.
- `packages/cli/src/commands/bindings.ts`, `packages/cli/src/commands/flags.ts`, and `packages/cli/src/commands/run.ts` parse and run commands.
- `packages/cli/src/middleware/payload.ts` and `packages/cli/src/middleware/ids.ts` own the payload attachment.

Exports: `CliModule`, `Command`, `CliMiddlewareId`, `CliPayloadMiddleware`, `commandFlags`, `declarations`, `UseCli`, `CommandLifecycle`, `CliInvocationLifecycle`, `CliInvocation`, and the CLI types.

Tests: `packages/cli/test`.

## @efkit/schema

Purpose: native Effect models, JSON Schema extraction, OpenAPI metadata, and per-transport payload and response decorators.

Band: Capabilities

Entrypoints: `.`, `./http`, `./ws`, `./messaging`, `./cli`, `./grpc`, `./tasks`, `./trpc`.

Key files:

- `packages/schema/src/decorators/operation.ts` declares operation metadata.
- `packages/schema/src/payload/base-payload.ts` and `packages/schema/src/payload/base-response.ts` implement payload and response declaration.
- `packages/schema/src/schemas/to-json-schema.ts` extracts JSON Schema.
- `packages/schema/src/events/http/payload.ts` and `packages/schema/src/events/http/response.ts` implement HTTP payload and response decorators.
- `packages/schema/src/events/grpc/payload.ts`, `packages/schema/src/events/grpc/response.ts`, and `packages/schema/src/events/grpc/schema-to-protobuf.ts` implement gRPC metadata.
- `packages/schema/src/events/trpc/payload.ts` and `packages/schema/src/events/trpc/response.ts` implement the tRPC payload and response declarations.
- `packages/schema/src/events/cli/payload.ts`, `packages/schema/src/events/ws/payload.ts`, `packages/schema/src/events/messaging/payload.ts`, and `packages/schema/src/events/tasks/payload.ts` implement the remaining transport payloads.

Exports: from `.`: `Model` and `decode`, re-exported from `effect/Schema` as `Class` and `decodeUnknownEffect`; `Operation`, `BasePayload`, `BaseResponse`, `schemaMetadata`, `toJsonSchema`, `toJsonSchemas`, `DocumentAdapter`, and the declaration types. `./http` exports `Payload`, `Response` and `HttpResponseSerializationMiddleware`; `./ws` exports `Payload` and `WsPayloadMiddleware`; `./messaging` exports `Payload` and `MessagingPayloadMiddleware`; `./grpc` exports `Payload`, `Response` and `schemaToProtobuf`; `./trpc` exports `Payload` and `Response`; `./cli` and `./tasks` export `Payload`.

Tests: `packages/schema/test`.

## @efkit/retry

Purpose: named retry policies for Promise and Effect methods and standalone functions.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/retry/src/policies/decision.ts` and `packages/retry/src/policies/token.ts` define the policy model.
- `packages/retry/src/decorators/retry.ts` and `packages/retry/src/decorators/use-retry.ts` attach policies.
- `packages/retry/src/runtime/retry.ts` runs the retry.
- `packages/retry/src/lib/validate-options.ts` validates options.

Exports: `RetryPolicy`, `UseRetry`, `Retry`, `retry`, and the retry types.

Tests: `packages/retry/test`.

## @efkit/rate-limit

Purpose: handler-level rate limiting with Effect's `RateLimiter`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/rate-limit/src/policy/rate-limit-policy.ts` creates a named policy.
- `packages/rate-limit/src/decorators/rate-limit.ts` attaches it to handlers.
- `packages/rate-limit/src/decorators/use-rate-limit.ts` registers quotas.
- `packages/rate-limit/src/decorators/use-rate-limiter.ts` provides the limiter.

Exports: `RateLimit`, `rateLimitPolicy`, `UseRateLimit`, `UseRateLimiter`, and the rate-limit types.

Tests: `packages/rate-limit/test`.

## @efkit/cache

Purpose: scoped named cache-aside policies and a bounded memory adapter.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/cache/src/decorators/use-cache.ts` registers policy providers.
- `packages/cache/src/decorators/cacheable.ts` binds policies to methods.
- `packages/cache/src/runtime/policy-handle.ts` manages scoped cache operations.
- `packages/cache/src/adapters/memory-backing.ts` provides bounded backing storage.

Exports: `UseCache`, `Cacheable`, `cache`, `memory`, `CacheError`, and the cache types.

Tests: `packages/cache/test`.

## @efkit/cache-redis

Purpose: adapt a host-supplied Effect Redis service to cache persistence.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/cache-redis/src/adapters/redis.ts` builds the Redis-backed cache adapter definition.

Exports: `redis`.

Tests: `packages/cache-redis/test`.

## @efkit/mikro-orm

Purpose: scoped MikroORM acquisition, named connections, forked units of work, transactions and repository shorthands.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/mikro-orm/src/decorators/use-mikro-orm.ts` registers lazy configuration and the scoped ORM.
- `packages/mikro-orm/src/decorators/use-repository.ts` binds an entity repository to a token.
- `packages/mikro-orm/src/services/mikro-orm-database.ts` owns work boundaries and shutdown draining.
- `packages/mikro-orm/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/mikro-orm/src/runtime/entity-manager.ts` reads a connection's context-aware manager.
- `packages/mikro-orm/src/runtime/repository.ts` reads an entity's repository from a manager.

Exports: `UseMikroOrm`, `UseRepository`, `MikroOrmDatabase`, `entityManager`, and `repository`.

Tests: `packages/mikro-orm/test`.

## @efkit/typeorm

Purpose: named TypeORM data sources whose lifetime Efkit owns when it initializes them, and a repository shorthand over TypeORM's own `getRepository`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/typeorm/src/decorators/use-typeorm.ts` acquires the host's `DataSource` for one name.
- `packages/typeorm/src/runtime/data-source.ts` is the Effect key of a named connection.
- `packages/typeorm/src/runtime/repository.ts` reads an entity's repository from a manager.
- `packages/typeorm/src/runtime/connection-key.ts` mints one Effect key per connection name.

Exports: `UseTypeOrm`, `dataSource`, and `repository`.

Tests: `packages/typeorm/test`.

## @efkit/drizzle

Purpose: named Drizzle connections. The host builds the database; Efkit acquires it at bootstrap, injects it as-is and closes the driver client at shutdown when the options supply `close`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/drizzle/src/decorators/use-drizzle.ts` registers each connection's provider over its options.
- `packages/drizzle/src/runtime/drizzle-database.ts` is the Effect key of a named connection.
- `packages/drizzle/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/drizzle/src/types/drizzle.ts` declares the database and `close` options.

Exports: `UseDrizzle`, `drizzleDatabase`, and the `DrizzleOptions` type.

Tests: `packages/drizzle/test`.

## @efkit/messaging

Purpose: transport-neutral message consumption and EventModule dispatch. Publishing lives in `@efkit/client`.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging/src/messaging.module.ts` registers consumers.
- `packages/messaging/src/decorators/use-messaging.ts` declares handlers.
- `packages/messaging/src/events/dispatch-message.ts` admits one operation per record.
- `packages/messaging/src/middleware/envelope.ts` and `packages/messaging/src/middleware/ids.ts` own the envelope attachment.

Exports: `MessagingModule`, `UseMessaging`, `OnMessage`, `MessagingMiddlewareId`, `prepareMessageRouting`, `messagingDeclarations`, `On` re-exported from `@efkit/events`, the `MessagingAdapterDefinition` type, and the messaging types.

Tests: `packages/messaging/test`.

## @efkit/messaging-kafka

Purpose: KafkaJS producer and consumer adapter for messaging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging-kafka/src/services/kafka-adapter.ts` implements the adapter.
- `packages/messaging-kafka/src/services/kafka.ts` builds the adapter definition.
- `packages/messaging-kafka/src/types/kafka.ts` declares the Kafka types.

Exports: `KafkaAdapter`, `kafka` and the Kafka types. `KafkaAdapter` is both a `MessagingAdapter` and a `ClientAdapter`; its publishing side is `KafkaClientAdapter` from `@efkit/client-kafka`.

Tests: `packages/messaging-kafka/test`.

## @efkit/messaging-socketio

Purpose: Socket.IO consumer adapter for messaging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/messaging-socketio/src/services/socketio.ts` builds the adapter definition.
- `packages/messaging-socketio/src/services/socket-io-adapter.ts` is the adapter.

Exports: `socketio`, `SocketIoAdapter`, and the `SocketIoOptions` type.

Tests: `packages/messaging-socketio/test`.

## @efkit/tasks

Purpose: typed tasks and cron schedules dispatched through `TaskLifecycle`, with the in-process adapter and the contract persistent adapters implement.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks/src/task.module.ts` registers workers, gates them on readiness and stops them before the event bus.
- `packages/tasks/src/decorators/on-task.ts`, `packages/tasks/src/decorators/on-schedule.ts`, and `packages/tasks/src/decorators/use-tasks.ts` declare handlers and registrations.
- `packages/tasks/src/events/plan-tasks.ts` validates a registration; `packages/tasks/src/events/dispatch-task.ts` runs one job.
- `packages/tasks/src/services/in-process-tasks.ts` implements the in-process adapter; `packages/tasks/src/services/task-registration.ts` implements `TaskService`.
- `packages/tasks/src/lib/every.ts` builds Effect `Cron` values; `packages/tasks/src/schedules/` normalizes and prepares schedules.
- `packages/tasks/src/lib/backend-keys.ts`, `packages/tasks/src/services/backend-submission.ts`, and `packages/tasks/src/services/backend-dispatch.ts` are shared by persistent adapters.

Exports: `TaskModule`, `UseTasks`, `OnTask`, `OnSchedule`, `TaskLifecycle`, `every`, `inProcessTasks`, `InProcessTasks`, the task errors, the adapter helpers, and the task types.

Tests: `packages/tasks/test`.

## @efkit/tasks-bullmq

Purpose: BullMQ adapter for tasks, with schedules as BullMQ job schedulers in Redis.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks-bullmq/src/services/bullmq.ts` builds the adapter definition and its `queue` token.
- `packages/tasks-bullmq/src/services/bullmq-tasks.ts` implements the adapter.

Exports: `bullMqTasks`, `BullMqTasks`, and the BullMQ adapter types.

Tests: `packages/tasks-bullmq/test`; the live tests need `EFKIT_TEST_REDIS_URL`.

## @efkit/tasks-agenda

Purpose: Agenda adapter for tasks over an application-supplied Agenda backend.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/tasks-agenda/src/services/agenda.ts` builds the adapter definition and its `agenda` token.
- `packages/tasks-agenda/src/services/agenda-tasks.ts` implements the adapter.

Exports: `agendaTasks`, `AgendaTasks`, and the Agenda adapter types.

Tests: `packages/tasks-agenda/test`; the live tests need `EFKIT_TEST_MONGODB_URI`.

## @efkit/schema-cli

Purpose: headless CLI generation of HTTP and tRPC OpenAPI, gRPC proto, messaging AsyncAPI and GraphQL SDL.

Band: Tooling

Entrypoints: `.`, `./openapi`.

Key files:

- `packages/schema-cli/src/decorators/use-schema-cli.ts` registers the command.
- `packages/schema-cli/src/commands/schema-generate.ts` declares the command handler.
- `packages/schema-cli/src/generators/` contains declaration-based generators.

Exports: `UseSchemaCli` and the `UseSchemaCliOptions` type. `./openapi` exports `httpOpenApiAdapter`.

Tests: `packages/schema-cli/test`.

## @efkit/logger

Purpose: backend-independent Effect logger adapters, Layers and module/decorator composition.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/logger/src/logger.module.ts` registers logging.
- `packages/logger/src/decorators/use-logger.ts` attaches logging.
- `packages/logger/src/lib/is-layer.ts` distinguishes Layer bindings.

Exports: `LoggerModule`, `UseLogger`, and the logger types, including `LoggerAdapter` and `LoggerAdapterDefinition`.

Tests: `packages/logger/test`.

## @efkit/logger-pino

Purpose: Pino adapter for Effect logging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/logger-pino/src/services/pino-logger.ts` builds the Pino logger.
- `packages/logger-pino/src/services/pino-adapter.ts` provides the adapter definition.

Exports: `pinoAdapter`, `makePinoLogger`, and the `PinoAdapterOptions` type.

Tests: `packages/logger-pino/test`.

## @efkit/logger-consola

Purpose: Consola adapter for Effect logging.

Band: Capabilities

Entrypoints: `.`.

Key files:

- `packages/logger-consola/src/services/consola-logger.ts` builds the Consola logger.
- `packages/logger-consola/src/services/consola-adapter.ts` provides the adapter definition.

Exports: `consolaAdapter`, `makeConsolaLogger`, and the `ConsolaAdapterOptions` type.

Tests: `packages/logger-consola/test`.

## apps/efkit

Purpose: the `@efkit/create` scaffolding application and client type generator: an Efkit CLI application with the commands `create`, `module:add`, `feature:add` and `type:generate`. See `apps/efkit/README.md` for local binaries, templates and commands.

Band: Application

Entrypoints: no `exports`. The binaries are `create` (`dist/create.js`) and `efkit` (`dist/index.js`).

Key files:

- `apps/efkit/src/main.ts` and `apps/efkit/src/cli.ts` are the entrypoints of the two executables.
- `apps/efkit/src/app.ts` is the composition root.
- `apps/efkit/src/modules/create/create.module.ts`, `apps/efkit/src/modules/module-add/module-add.module.ts`, `apps/efkit/src/modules/feature-add/feature-add.module.ts`, and `apps/efkit/src/modules/type-generate/type-generate.module.ts` implement the four commands.
- `apps/efkit/templates/` holds the project, capability and feature templates.
- `apps/efkit/tsdown.config.ts` builds both entrypoints with `efkitCompiler()`.

Exports: none.

Tests: `apps/efkit/test`.

## apps/benchmark

Purpose: private development benchmarks for framework and transport critical paths.

Band: Application

Entrypoints: none.

Key files:

- `apps/benchmark/suite/run.ts`, `apps/benchmark/suite/workload.ts`, and the other `suite` files run the comparisons.
- `apps/benchmark/bench/selector.ts`, `apps/benchmark/bench/stage.ts`, and `apps/benchmark/bench/profile.ts` hold isolated microbenches.
- `apps/benchmark/REPORT.md` records measured results.
- `apps/benchmark/README.md` documents the workloads.

Exports: none.

Tests: no test files. The `package.json` `test` script runs the suite in verify mode, and the root `benchmark:verify` command runs it.

## apps/docs

Purpose: the `@efkit/docs` documentation site, an Astro Starlight application. Its build generates the API reference with TypeDoc from the built declaration entrypoints, and its `check:*` scripts verify the site's links, references, versions and examples.

Band: Application

Entrypoints: none.

Key files:

- `apps/docs/astro.config.mjs` configures Starlight, the TypeDoc reference plugins and the version checks.
- `apps/docs/src/content/docs/` holds the site's pages.
- `apps/docs/examples/` holds the runnable examples the pages include.
- `apps/docs/scripts/build.mjs` builds the site; the `check-*.mjs` scripts beside it run the documentation checks.
- `apps/docs/src/versions.mjs` lists the documented release snapshots.

Exports: none.

Tests: no test directory. The `check:*` scripts of `apps/docs/package.json` run the site's checks, and the root `docs:site:check` script runs them together.

## apps/example-cli

Purpose: the canonical small application. Its greeting module declares the `@app/greeting` settings and provides an in-memory repository, a greeting service and a greeting command through generator providers; the application's own `CliModule` runs the command after readiness.

Band: Application

Entrypoints: none.

Key files:

- `apps/example-cli/src/main.ts` and `apps/example-cli/src/app.ts` are the entrypoint and composition root.
- `apps/example-cli/src/config/application.ts` supplies app settings.
- `apps/example-cli/src/infrastructure/logging/logging.module.ts` wires the Pino logger capability, and `apps/example-cli/src/infrastructure/cli/cli.module.ts` is the application's own command runner.
- `apps/example-cli/src/modules/greeting/greeting.module.ts` composes the feature.
- `apps/example-cli/src/modules/greeting/presentation/commands/greet.commands.ts` declares the command.

Exports: none.

Tests: `apps/example-cli/test`.

## apps/example-grpc

Purpose: a small gRPC example.

Band: Application

Entrypoints: none.

Key files:

- `apps/example-grpc/src/main.ts`, `apps/example-grpc/src/app.ts`, and `apps/example-grpc/src/cli.ts` are the entrypoints.
- `apps/example-grpc/src/modules/greeter/greeter.module.ts` composes the feature.
- `apps/example-grpc/src/modules/greeter/presentation/handlers/say-hello.handlers.ts` declares the handler.

Exports: none.

Tests: `apps/example-grpc/test`.

## apps/example-kafka

Purpose: a Kafka consumer and publisher that share one `kafka()` adapter through `UseMessaging` and `UseClient`.

Band: Application

Entrypoints: none.

Key files:

- `apps/example-kafka/src/main.ts` and `apps/example-kafka/src/app.ts` are the entrypoint and composition root.
- `apps/example-kafka/src/cli.ts` runs `UseSchemaCli`, and `apps/example-kafka/src/config/kafka.ts` supplies the broker settings.
- `apps/example-kafka/src/modules/orders/orders.module.ts` composes the feature.
- `apps/example-kafka/src/modules/orders/presentation/handlers/order-created.handlers.ts` declares the handler.
- `apps/example-kafka/src/modules/orders/infrastructure/services/publisher.service.ts` publishes through the injected client.

Exports: none.

Tests: `apps/example-kafka/test`.

## apps/example-protocols

Purpose: a tRPC server and a Socket.IO server in one application.

Band: Application

Entrypoints: none.

Key files:

- `apps/example-protocols/src/main.ts` and `apps/example-protocols/src/app.ts` are the entrypoint and composition root.
- `apps/example-protocols/src/cli.ts` runs `UseSchemaCli`, and `apps/example-protocols/src/config/protocols.ts` supplies the ports.
- `apps/example-protocols/src/modules/greeter/greeter.module.ts` composes the feature.
- `apps/example-protocols/src/modules/greeter/presentation/handlers/trpc-hello.handlers.ts` and `apps/example-protocols/src/modules/greeter/presentation/handlers/socket-hello.handlers.ts` declare the handlers.

Exports: none.

Tests: `apps/example-protocols/test`.

## apps/example-uws

Purpose: an HTTP application with service keys and signal-aware shutdown over uWebSockets.js.

Band: Application

Entrypoints: none.

Key files:

- `apps/example-uws/src/main.ts` and `apps/example-uws/src/app.ts` are the entrypoint and composition root.
- `apps/example-uws/src/config/http.ts` supplies HTTP settings.
- `apps/example-uws/src/modules/greeting/greeting.module.ts` composes the feature.
- `apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts` and `apps/example-uws/src/modules/greeting/presentation/handlers/post-greeting.handlers.ts` declare the routes.

Exports: none.

Tests: `apps/example-uws/test`.
