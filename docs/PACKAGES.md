# Packages

Reference for the workspace packages and example applications. Each entry lists the responsibility, the public entrypoints, the key source files, the main exports, and the test location.

## @efkit/utils

Purpose: framework-free typed tokens, decorator composition and target resolution, and shared types. It has no Efkit, Effect, or Node runtime dependency.

Entrypoints: `.`.

Key files:

- `packages/utils/src/index.ts` exports the public surface.
- `packages/utils/src/lib/create-token.ts` creates typed Symbol tokens.
- `packages/utils/src/lib/apply-decorators.ts` applies decorators left to right.
- `packages/utils/src/lib/resolve-decorator-target.ts` resolves class and method targets.

Main exports: `applyDecorators`, `createToken`, `resolveDecoratorTarget`, and the decorator and token types.

Tests: no dedicated test directory.

## @efkit/core

Purpose: module composition, DI, metadata, resource scopes, and isolated lifecycles. Core is the mechanism layer that capability packages build on.

Entrypoints: `.`, `./contracts`, `./extension`, `./runtime`.

Key files:

- `packages/core/src/decorators/module.ts` declares `@Module`.
- `packages/core/src/decorators/use-module.ts` and `packages/core/src/decorators/use-layer.ts` declare composition and providers.
- `packages/core/src/metadata/declarations.ts` owns declaration storage and revision snapshots, and `packages/core/src/services/metadata-registry.ts` is the per-application registry.
- `packages/core/src/services/effect-di-container.ts` is the `DIContainer` the runtime attaches, and `packages/core/src/services/effect-runtime-session.ts` holds and resolves its bindings.
- `packages/core/src/services/effect-operation-scope.ts` is the default `OperationScope`, the boundary of a request-provider operation.
- `packages/core/src/services/effect-lifecycle-runner.ts` and `packages/core/src/services/lifecycle-store.ts` own isolated execution.
- `packages/core/src/runtime/create-module-runtime.ts`, `packages/core/src/runtime/compile-lifecycle.ts`, and `packages/core/src/runtime/run-lifecycle.ts` own composition and execution.
- `packages/core/src/runtime/invoke.ts` normalizes hook and handler results.
- `packages/core/src/runtime/service-key.ts` exports `serviceKey`, and `packages/core/src/runtime/service-bindings.ts` holds the class services bound to Efkit-constructed instances.
- `packages/core/src/providers/create-provider-plan.ts` reads method bindings and `serviceKey` facts and binds their values when a class is constructed.
- `packages/core/src/provider.module.ts` collects provider declarations.

Main exports: `Module`, `UseModule`, `UseLayer`, `ProviderModule`, `ModuleInfo`, `ConfigService` (`SettingsService`), `DIContainer`, `MetadataRegistry`, `SetMetadata`, `GetMetadata`, `invoke`, `serviceKey`, `createModuleRuntime` (`createModuleCoordinator`), `runLifecycle`, `moduleLayer`, `CurrentLifecycle`, `LoggingService`, `ApplicationConfig`, and the core types.

Tests: `packages/core/test`.

## @efkit/app

Purpose: scoped Effect application creation, startup and shutdown policy, and the Promise-facing host boundary.

Entrypoints: `.`, `./effect`, `./host`.

Key files:

- `packages/app/src/bootstrap/create-application.ts` builds the complete application program.
- `packages/app/src/bootstrap/create-module-application.ts` is the advanced scoped acquisition API.
- `packages/app/src/bootstrap/application-layer.ts` returns the application Layer.
- `packages/app/src/bootstrap/create-program.ts` composes direct Effect programs.
- `packages/app/src/bootstrap/create-application-host.ts` and `packages/app/src/bootstrap/bootstrap.ts` host the Promise boundary.
- `packages/app/src/services/application.ts`, `packages/app/src/services/application-runtime.ts`, and `packages/app/src/services/application-host.ts` own application state and hosting.

Main exports from `.`: `createApplication`, `createProgram`, `createModuleApplication`, `ApplicationConfig`, `Application`, and `applicationLayer`. The `./effect` entrypoint adds the `application` alias. The `./host` entrypoint adds `createApplicationHost` and `bootstrap`.

Tests: `packages/app/test`.

## @efkit/events

Purpose: event handlers, method-stage middleware, and event lifecycle definitions. It is the dispatch engine that transports share.

Entrypoints: `.`, `./chain`.

Key files:

- `packages/events/src/services/event-bus.ts` owns dispatch.
- `packages/events/src/event.module.ts` registers handlers and lifecycles.
- `packages/events/src/events/configure-events.ts` builds the bus plan.
- `packages/events/src/events/prepare-event-bus.ts` is the parameterized seam for isolated tests.
- `packages/events/src/events/message-lifecycle.ts` is the generic message lifecycle.
- `packages/events/src/decorators/on.ts`, `packages/events/src/decorators/on-stage.ts`, `packages/events/src/decorators/use-middleware.ts`, and `packages/events/src/decorators/on-error.ts` declare dispatch and middleware.

Main exports: `EventBus` (`EventDispatcher`), `EventModule`, `MessageLifecycle`, `On`, `OnError`, `OnStage`, `Middleware`, `UseEvents`, `UseMiddleware`, `EventPriority`, `EventTimeoutError`, `eventMetadata`, `eventName`, `eventRoutingKey`, `patternGroup`, `parseEventPattern`, the `EventStore` and `DispatchState` type aliases, and the event types. `./chain` exports `createChainHandler`.

Tests: `packages/events/test`.

## @efkit/compiler

Purpose: tsrs `serviceKey` analysis, generated class facts, and TypeScript emission through a tsdown or Rolldown plugin.

Entrypoint: `.`.

Key files:

- `packages/compiler/src/compiler/efkit-compiler.ts` wraps the plugin.
- `packages/compiler/src/compiler/tsrs-analyzer.ts` resolves the canonical `serviceKey` export of `@efkit/core` and analyzes class methods.
- `packages/compiler/src/compiler/service-access.ts` finds the `serviceKey` calls, tokens and receiver edits of each class's instance methods.
- `packages/compiler/src/compiler/injection-plugin.ts` and `packages/compiler/src/compiler/injection-edits.ts` generate wiring.
- `packages/compiler/src/compiler/tsrs-transform.ts` supports tests without service-key analysis.

Main exports: `efkitCompiler`, `tsrsTransform`, and the `CompilerOptions` type.

Tests: `packages/compiler/test`.

## @efkit/oxlint-plugin

Purpose: export structure and clean-architecture boundary enforcement.

Entrypoint: `.`.

Key files:

- `packages/oxlint-plugin/src/plugins/plugin.ts` registers the rules.
- `packages/oxlint-plugin/src/rules/architecture.ts`, `packages/oxlint-plugin/src/rules/clean-architecture.ts`, `packages/oxlint-plugin/src/rules/folder-convention.ts`, and `packages/oxlint-plugin/src/rules/one-export-per-file.ts` implement the rules.
- `packages/oxlint-plugin/src/architecture/define-architecture.ts`, `packages/oxlint-plugin/src/architecture/check-dependency.ts`, and `packages/oxlint-plugin/src/architecture/resolve-import.ts` implement the policy engine.
- `packages/oxlint-plugin/src/contracts/consts/policy-schema.ts` declares the policy schema.

Main exports: the default plugin, `defineArchitecture`, and the policy types.

Tests: `packages/oxlint-plugin/test`.

## @efkit/config

Purpose: development-only TypeScript and Oxlint profiles for packages, applications, and tooling.

Entrypoints: `./architecture`, `./ts-config.json`, `./ts-config.module.json`, `./ts-config.app.json`, `./ts-config.tooling.json`, `./oxlint`, `./oxlint/base`, `./oxlint/module`, `./oxlint/package`, `./oxlint/app`, `./oxlint/tooling`.

Key files:

- `packages/config/package.json` declares the exports.
- `packages/config/ts-config.json`, `packages/config/ts-config.module.json`, `packages/config/ts-config.app.json`, and `packages/config/ts-config.tooling.json` are the TypeScript profiles.
- `packages/config/oxlint.js`, `packages/config/oxlint.module.js`, `packages/config/oxlint.app.js`, and `packages/config/oxlint.tooling.js` are the Oxlint presets.
- `packages/config/architecture.js` and the `architecture-*.js` files hold Efkit architecture presets.

Main exports: configuration assets only, no runtime API.

Tests: `packages/config/test`.

## @efkit/http

Purpose: transport-independent HTTP module and class route decorators over event dispatch.

Entrypoint: `.`.

Key files:

- `packages/http/src/http.module.ts` registers HTTP handlers.
- `packages/http/src/events/request-lifecycle.ts` declares `HttpRequestLifecycle`.
- `packages/http/src/events/request.module.ts` and `packages/http/src/events/dispatch-request.ts` prepare and run route dispatches.
- `packages/http/src/decorators/use-http.ts`, `packages/http/src/decorators/get.ts`, and the other method decorators declare routes.
- `packages/http/src/routing/register-handlers.ts` registers declared routes on Effect's `HttpRouter`.
- `packages/http/src/middleware/payload.ts` and `packages/http/src/middleware/response.ts` implement boundary middleware.

Main exports: `HttpModule`, `HttpRequestLifecycle` (`RequestLifecycle`), `UseHttp`, `OnHttpError`, the HTTP method decorators (`Get`, `Post`, `Put`, `Patch`, `Delete`, `Head`, `Options`, `Trace`), `Query`, `Sse`, `HttpCsrfMiddleware`, `HttpPayloadMiddleware`, `HttpResponseMiddleware`, `HttpMiddlewareId`, body parsers, upload contracts, and the HTTP types.

Tests: `packages/http/test`.

## @efkit/file-storage

Purpose: scoped streaming storage and a local filesystem implementation.

Entrypoint: `.`.

Main exports: `UploadStorage` and `FileStorage`. HTTP re-exports both.

Tests: `packages/file-storage/test` and `packages/http/test/upload.test.ts`.

## @efkit/health

Purpose: named service health reports, HTTP liveness, and readiness with an application-local registry.

Entrypoint: `.`. See the [health README](../packages/health/README.md).

Main exports: `UseHealth`, `UseHealthService`, `HealthService`, `HealthController`,
`HealthModule`, `HealthRegistry`, `HealthOptions`, `HealthProbes`, and the health
report, probe, and options types.

Tests: `packages/health/test`.

## @efkit/http-uws

Purpose: experimental uWebSockets.js replacement for `NodeHttpServer`; it provides Effect's `HttpServer` without Efkit packages.

Entrypoint: `.`.

Key files:

- `packages/http-uws/src/server/layer.ts` builds the transport Layer.
- `packages/http-uws/src/server/make-handler.ts` runs the served Effect HTTP application for each uWS request.
- `packages/http-uws/src/server/server-request.ts`, `packages/http-uws/src/server/request-body.ts`, `packages/http-uws/src/server/response-head.ts`, and `packages/http-uws/src/server/write-response.ts` own the request and response boundary.
- `packages/http-uws/src/server/websocket.ts` owns WebSocket upgrades.

Main exports: `layer` and the `ServerOptions` type.

Tests: `packages/http-uws/test` (standalone transport) and `apps/example-uws/test` (Efkit integration).

## @efkit/client

Purpose: injectable outbound facades. `UseClient` registers a client definition or an adapter under a token and, with `middleware`, runs each call through `ClientLifecycle`. The messaging publishing abstractions live here.

Entrypoint: `.`.

Key files:

- `packages/client/src/decorators/use-client.ts` declares `UseClient`.
- `packages/client/src/events/client-lifecycle.ts` declares `ClientLifecycle`, and `packages/client/src/events/client-call-handler.ts` is the call handler each registration subclasses.
- `packages/client/src/services/client-call.ts` binds a registration's calls to its handler, `packages/client/src/services/messaging-client.ts` builds the standard outbound facade, and `packages/client/src/services/intercept-messaging-client.ts` routes publications through the call lifecycle.

Main exports: `UseClient`, `ClientLifecycle`, `JsonMessageCodec`, `messagingClient`, `interceptMessagingClient`, and the client and messaging types.

Tests: `packages/client/test`.

## @efkit/client-fetch

Purpose: outbound HTTP client: Effect's `HttpClient` over `fetch`, and a `fetchApi` client typed by an OpenAPI `Paths` type.

Entrypoint: `.`.

Key files:

- `packages/client-fetch/src/services/fetch-client.ts` builds the `HttpClient`; `packages/client-fetch/src/services/fetch-api.ts` and `packages/client-fetch/src/api/make-api.ts` build the typed client over it.
- `packages/client-fetch/src/codegen/generate-api-paths.ts` writes the `Paths` TypeScript of an OpenAPI document.
- `packages/client-fetch/src/middleware/oidc-auth.ts`, `packages/client-fetch/src/middleware/static-auth.ts`, and `packages/client-fetch/src/middleware/token-endpoint-auth.ts` are the auth middleware; `packages/client-fetch/src/auth/` holds their token handling.

Main exports: `fetchClient`, `fetchApi`, `generateApiPaths`, `ApiError`, `OidcAuthMiddleware`, `StaticAuthMiddleware`, `TokenEndpointAuthMiddleware`, and the API and auth types.

Tests: `packages/client-fetch/test`.

## @efkit/client-grpc

Purpose: outbound unary gRPC client over `@grpc/grpc-js`, built on a generated client class.

Entrypoint: `.`.

Key files: `packages/client-grpc/src/services/grpc-client.ts` builds the client definition and `packages/client-grpc/src/types/grpc.ts` declares the types.

Main exports: `grpcClient` and the gRPC client types.

Tests: `packages/client-grpc/test`.

## @efkit/client-kafka

Purpose: the publishing side of Kafka. It never opens a consumer.

Entrypoint: `.`.

Key files: `packages/client-kafka/src/services/kafka-client.ts` builds the publish-only adapter definition and `packages/client-kafka/src/services/kafka-client-adapter.ts` is the adapter that `@efkit/messaging-kafka` builds on.

Main exports: `kafkaClient`, `KafkaClientAdapter`, and the Kafka client types.

Tests: `packages/client-kafka/test`.

## @efkit/messaging-ws

Purpose: native WebSocket connection handlers over Effect HTTP and sockets.

Entrypoint: `.`.

Key files:

- `packages/messaging-ws/src/decorators/use-ws.ts` declares WebSocket handlers.
- `packages/messaging-ws/src/events/dispatch-connection.ts` and `packages/messaging-ws/src/events/prepare-frame-dispatch.ts` own frame admission.
- `packages/messaging-ws/src/codecs/json.ts` and `packages/messaging-ws/src/codecs/plaintext.ts` decode and encode frames.
- `packages/messaging-ws/src/middleware/envelope.ts` and `packages/messaging-ws/src/middleware/ids.ts` own the envelope attachment.

Main exports: `UseWS`, `ws`, `WsAdapter`, `WsMiddlewareId`, `PlaintextCodec`, `JsonCodec`, an `On` re-export, and the WebSocket types.

Tests: `packages/messaging-ws/test`.

## @efkit/rpc

Purpose: protocol-neutral RPC registration. `UseRpc` serves handlers through an `RpcAdapter`; registrations that select the same adapter token share one adapter and listener.

Entrypoint: `.`.

Key files:

- `packages/rpc/src/decorators/use-rpc.ts` declares `UseRpc`.
- `packages/rpc/src/rpc.module.ts` groups registrations by adapter and starts each adapter's `serve`.
- `packages/rpc/src/events/lifecycle.ts` declares `RpcLifecycle`.
- `packages/rpc/src/services/server-provider.ts` builds a server adapter's provider, `packages/rpc/src/services/host-calls.ts` runs calls that arrive from host callbacks, `packages/rpc/src/services/listen-http.ts` listens on a port, and `packages/rpc/src/services/schema-call.ts` dispatches one schema-typed method.

Main exports: `UseRpc`, `RpcModule`, `RpcLifecycle`, `rpcDeclarations`, `HostCalls`, `listenHttp`, `serverProvider`, `schemaCall`, and the RPC types.

Tests: `packages/rpc/test`.

## @efkit/rpc-grpc

`grpcServer()` returns an `RpcAdapterDefinition` for `UseRpc`; `UseGrpc` is the shorthand.
Descriptors and wire codecs come from Effect's `effect/protobuf` (`ProtobufDescriptor`,
`ProtobufDescriptorProto`, `ProtobufMessage`). `compilePlan` returns each RPC's `output`
as a `ProtobufDescriptor.MessageDescriptor`.

Purpose: code-first unary and client-streaming gRPC handlers and protobuf export.

Entrypoint: `.`.

Key files:

- `packages/rpc-grpc/src/decorators/unary.ts`, `packages/rpc-grpc/src/decorators/stream.ts`, and `packages/rpc-grpc/src/decorators/use-grpc.ts` declare methods and the shorthand.
- `packages/rpc-grpc/src/services/grpc-server.ts` builds the adapter definition and `packages/rpc-grpc/src/services/grpc-adapter.ts` is the adapter.
- `packages/rpc-grpc/src/services/serve.ts`, `packages/rpc-grpc/src/services/unary-call.ts`, and `packages/rpc-grpc/src/services/stream-call.ts` own the listener and calls, with `packages/rpc-grpc/src/protobuf/encode-response.ts` encoding replies.
- `packages/rpc-grpc/src/protobuf/compile-plan.ts` resolves the plan and reads each RPC's `@Operation` documentation, `packages/rpc-grpc/src/protobuf/emit-proto.ts` emits each package's text and `FileDescriptorProto` from the same declarations, and `packages/rpc-grpc/src/protobuf/define-message.ts` validates message declarations.

Main exports: `GrpcAdapter`, `grpcServer`, `UseGrpc`, `compilePlan`, `Unary`, `GrpcMiddlewareId`, `GrpcPayloadMiddleware`, `grpcDeclarations`, `defineMessage`, and the gRPC types.

Tests: no dedicated test directory.

## @efkit/graphql

Purpose: GraphQL operation declarations, schema compilation from those declarations, and RPC lifecycle dispatch against a prebuilt schema.

Entrypoint: `.`.

Key files:

- `packages/graphql/src/decorators/graphql-operation.ts`, `packages/graphql/src/decorators/query.ts`, `packages/graphql/src/decorators/payload.ts`, and `packages/graphql/src/decorators/response.ts` declare operations.
- `packages/graphql/src/decorators/use-graphql.ts` registers handlers through RPC.
- `packages/graphql/src/services/compile-schema.ts` compiles the declared schemas into a GraphQL document.
- `packages/graphql/src/services/bind-schema.ts` binds schema fields to event dispatch.

Main exports: `GraphqlOperation`, `Query`, `Payload`, `Response`, `UseGraphql`, `compileGraphqlSchema`, and GraphQL context types.

Tests: `packages/graphql/test`.

## @efkit/graphql-yoga

Purpose: scoped GraphQL Yoga RPC adapter.

Entrypoint: `.`.

Key files: `packages/graphql-yoga/src/services/yoga.ts` and `packages/graphql-yoga/src/services/yoga-adapter.ts`.

Main exports: `yoga`, `YogaAdapter`, and `YogaOptions`.

Tests: `packages/graphql-yoga/test`.

## @efkit/graphql-apollo

Purpose: scoped Apollo Server RPC adapter.

Entrypoint: `.`.

Key files: `packages/graphql-apollo/src/services/apollo.ts` and `packages/graphql-apollo/src/services/apollo-adapter.ts`.

Main exports: `apollo`, `ApolloAdapter`, and `ApolloOptions`.

Tests: `packages/graphql-yoga/test`.

## @efkit/rpc-trpc

Purpose: tRPC query and mutation handlers served through an Effect HTTP server.

Entrypoint: `.`.

Key files:

- `packages/rpc-trpc/src/decorators/procedure.ts` declares `Procedure`, `packages/rpc-trpc/src/metadata/declarations.ts` holds the procedure, payload and response declaration tokens, and `packages/rpc-trpc/src/decorators/use-trpc.ts` is the shorthand for `UseRpc` with `trpcServer`.
- `packages/rpc-trpc/src/services/trpc-server.ts` builds the adapter definition and `packages/rpc-trpc/src/services/trpc-adapter.ts` is the adapter.
- `packages/rpc-trpc/src/services/trpc-methods.ts` lists the declared procedures, `packages/rpc-trpc/src/services/trpc-call.ts` builds one method's dispatch, and `packages/rpc-trpc/src/services/trpc-http-handlers.ts` builds the HTTP handlers that route requests to the adapter.

Main exports: `UseTrpc`, `Procedure`, `TrpcAdapter`, `trpcServer`, `trpcMethods`, `trpcDeclarations`, and the tRPC types.

Tests: `packages/rpc-trpc/test`.

## @efkit/cli

Purpose: decorated commands with schema-backed flags and scoped event dispatch.

Entrypoint: `.`.

Key files:

- `packages/cli/src/cli.module.ts` registers commands.
- `packages/cli/src/decorators/command.ts` and `packages/cli/src/decorators/use-cli.ts` declare commands.
- `packages/cli/src/events/invocation-lifecycle.ts` and `packages/cli/src/events/command-lifecycle.ts` declare the two lifecycles.
- `packages/cli/src/commands/bindings.ts`, `packages/cli/src/commands/flags.ts`, and `packages/cli/src/commands/run.ts` parse and run commands.
- `packages/cli/src/middleware/payload.ts` and `packages/cli/src/middleware/ids.ts` own the payload attachment.

Main exports: `CliModule`, `Command`, `CliMiddlewareId`, `CliPayloadMiddleware`, `commandFlags`, `declarations`, `UseCli`, `CommandLifecycle`, `CliInvocationLifecycle`, `CliInvocation`, and the CLI types.

Tests: `packages/cli/test`.

## @efkit/schema

Purpose: native Effect models, JSON Schema extraction, OpenAPI metadata, and per-transport payload and response decorators.

Entrypoints: `.`, `./http`, `./ws`, `./messaging`, `./cli`, `./grpc`, `./tasks`, `./trpc`.

Key files:

- `packages/schema/src/decorators/operation.ts` declares operation metadata.
- `packages/schema/src/payload/base-payload.ts`, `packages/schema/src/payload/base-response.ts`, and `packages/schema/src/payload/parse-payload.ts` implement payload declaration and parsing.
- `packages/schema/src/schemas/to-json-schema.ts` extracts JSON Schema.
- `packages/schema/src/events/http/payload.ts` and `packages/schema/src/events/http/response.ts` implement HTTP payload and response decorators.
- `packages/schema/src/events/grpc/payload.ts`, `packages/schema/src/events/grpc/response.ts`, and `packages/schema/src/events/grpc/schema-to-protobuf.ts` implement gRPC metadata.
- `packages/schema/src/events/trpc/payload.ts` and `packages/schema/src/events/trpc/response.ts` implement the tRPC payload and response declarations.
- `packages/schema/src/events/cli/payload.ts`, `packages/schema/src/events/ws/payload.ts`, `packages/schema/src/events/messaging/payload.ts`, and `packages/schema/src/events/tasks/payload.ts` implement the remaining transport payloads.

Main exports: `Model` (`Class`), `decode`, `Operation`, `BasePayload`, `BaseResponse`, `parsePayload`, `schemaMetadata`, `toJsonSchema`, and the per-transport `Payload` and `Response` decorators and middleware.

Tests: `packages/schema/test`.

## @efkit/retry

Purpose: named retry policies for Promise and Effect methods and standalone functions.

Entrypoint: `.`.

Key files:

- `packages/retry/src/policies/decision.ts` and `packages/retry/src/policies/token.ts` define the policy model.
- `packages/retry/src/decorators/retry.ts` and `packages/retry/src/decorators/use-retry.ts` attach policies.
- `packages/retry/src/runtime/retry.ts` runs the retry.
- `packages/retry/src/lib/validate-options.ts` validates options.

Main exports: `RetryPolicy`, `UseRetry`, `Retry`, `retry`, and the retry types.

Tests: `packages/retry/test`.

## @efkit/rate-limit

Purpose: handler-level rate limiting with Effect's `RateLimiter`.

Entrypoint: `.`.

Key files:

- `packages/rate-limit/src/policy/rate-limit-policy.ts` creates a named policy.
- `packages/rate-limit/src/decorators/rate-limit.ts` attaches it to handlers.
- `packages/rate-limit/src/decorators/use-rate-limit.ts` registers quotas.
- `packages/rate-limit/src/decorators/use-rate-limiter.ts` provides the limiter.

Main exports: `RateLimit`, `rateLimitPolicy`, `UseRateLimit`, `UseRateLimiter`,
and the rate-limit types.

Tests: `packages/rate-limit/test`.

## @efkit/cache

Purpose: scoped named cache-aside policies and a bounded memory adapter.

Entrypoint: `.`.

Key files:

- `packages/cache/src/decorators/use-cache.ts` registers policy providers.
- `packages/cache/src/decorators/cacheable.ts` binds policies to methods.
- `packages/cache/src/runtime/policy-handle.ts` manages scoped cache operations.
- `packages/cache/src/adapters/memory-backing.ts` provides bounded backing storage.

Main exports: `UseCache`, `Cacheable`, `cache`, `memory`, `CacheError`, and the
cache types.

Tests: `packages/cache/test`.

## @efkit/cache-redis

Purpose: adapt a host-supplied Effect Redis service to cache persistence.

Entrypoint: `.`.

Key file: `packages/cache-redis/src/adapters/redis.ts`.

Main export: `redis`.

Tests: `packages/cache-redis/test`.

## @efkit/mikro-orm

Purpose: scoped MikroORM acquisition, named connections, forked units of work,
transactions and repository shorthands.

Entrypoint: `.`.

Key files:

- `packages/mikro-orm/src/decorators/use-mikro-orm.ts` registers lazy configuration and the scoped ORM.
- `packages/mikro-orm/src/decorators/use-repository.ts` binds an entity repository to a token.
- `packages/mikro-orm/src/services/mikro-orm-database.ts` owns work boundaries and shutdown draining.
- `packages/mikro-orm/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/mikro-orm/src/runtime/entity-manager.ts` reads a connection's context-aware manager.
- `packages/mikro-orm/src/runtime/repository.ts` reads an entity's repository from a manager.

Main exports: `UseMikroOrm`, `UseRepository`, `MikroOrmDatabase`, `entityManager`, and `repository`.

Tests: `packages/mikro-orm/test`.

## @efkit/typeorm

Purpose: named TypeORM data sources whose lifetime Efkit owns when it initializes them, and a
repository shorthand over TypeORM's own `getRepository`.

Entrypoint: `.`.

Key files:

- `packages/typeorm/src/decorators/use-typeorm.ts` acquires the host's `DataSource` for one name.
- `packages/typeorm/src/runtime/data-source.ts` is the Effect key of a named connection.
- `packages/typeorm/src/runtime/repository.ts` reads an entity's repository from a manager.
- `packages/typeorm/src/runtime/connection-key.ts` mints one Effect key per connection name.

Main exports: `UseTypeOrm`, `dataSource`, and `repository`.

Tests: `packages/typeorm/test`.

## @efkit/drizzle

Purpose: named Drizzle connections. The host builds the database; Efkit acquires
it at bootstrap, injects it as-is and closes the driver client at shutdown when
the options supply `close`.

Entrypoint: `.`.

Key files:

- `packages/drizzle/src/decorators/use-drizzle.ts` registers each connection's provider over its options.
- `packages/drizzle/src/runtime/drizzle-database.ts` is the Effect key of a named connection.
- `packages/drizzle/src/runtime/connection-key.ts` mints one Effect key per connection name.
- `packages/drizzle/src/types/drizzle.ts` declares the database and `close` options.

Main exports: `UseDrizzle`, `drizzleDatabase`, and the `DrizzleOptions` type.

Tests: `packages/drizzle/test`.

## @efkit/messaging

Purpose: transport-neutral message consumption and EventModule dispatch. Publishing lives in `@efkit/client`.

Entrypoint: `.`.

Key files:

- `packages/messaging/src/messaging.module.ts` registers consumers.
- `packages/messaging/src/decorators/use-messaging.ts` declares handlers.
- `packages/messaging/src/events/dispatch-message.ts` admits one operation per record.
- `packages/messaging/src/middleware/envelope.ts` and `packages/messaging/src/middleware/ids.ts` own the envelope attachment.

Main exports: `MessagingModule`, `UseMessaging`, `MessagingAdapterDefinition`, `MessagingMiddlewareId`, an `On` re-export, and the messaging types.

Tests: `packages/messaging/test`.

## @efkit/messaging-kafka

Purpose: KafkaJS producer and consumer adapter for messaging.

Entrypoint: `.`.

Key files:

- `packages/messaging-kafka/src/services/kafka-adapter.ts` implements the adapter.
- `packages/messaging-kafka/src/types/kafka.ts` declares the Kafka types.

Main exports: `KafkaAdapter`, `kafka` and the Kafka types. `KafkaAdapter` is both a `MessagingAdapter` and a `ClientAdapter`; its publishing side is `KafkaClientAdapter` from `@efkit/client-kafka`.

Tests: `packages/messaging-kafka/test`.

## @efkit/messaging-socketio

Purpose: Socket.IO consumer adapter for messaging.

Entrypoint: `.`.

Key files: `packages/messaging-socketio/src/services/socketio.ts` builds the adapter definition and `packages/messaging-socketio/src/services/socket-io-adapter.ts` is the adapter.

Main exports: `socketio`, `SocketIoAdapter`, and the `SocketIoOptions` type.

Tests: `packages/messaging-socketio/test`.

## @efkit/tasks

Purpose: typed tasks and cron schedules dispatched through `TaskLifecycle`, with the in-process adapter and the contract persistent adapters implement.

Entrypoint: `.`.

Key files:

- `packages/tasks/src/task.module.ts` registers workers, gates them on readiness and stops them before the event bus.
- `packages/tasks/src/decorators/on-task.ts`, `packages/tasks/src/decorators/on-schedule.ts`, and `packages/tasks/src/decorators/use-tasks.ts` declare handlers and registrations.
- `packages/tasks/src/events/plan-tasks.ts` validates a registration; `packages/tasks/src/events/dispatch-task.ts` runs one job.
- `packages/tasks/src/services/in-process-tasks.ts` implements the in-process adapter; `packages/tasks/src/services/task-registration.ts` implements `TaskService`.
- `packages/tasks/src/lib/every.ts` builds Effect `Cron` values; `packages/tasks/src/schedules/` normalizes and prepares schedules.
- `packages/tasks/src/lib/backend-keys.ts`, `packages/tasks/src/services/backend-submission.ts`, and `packages/tasks/src/services/backend-dispatch.ts` are shared by persistent adapters.

Main exports: `TaskModule`, `UseTasks`, `OnTask`, `OnSchedule`, `TaskLifecycle`, `every`, `inProcessTasks`, `InProcessTasks`, the task errors, the adapter helpers, and the task types.

Tests: `packages/tasks/test`.

## @efkit/tasks-bullmq

Purpose: BullMQ adapter for tasks, with schedules as BullMQ job schedulers in Redis.

Entrypoint: `.`.

Key files:

- `packages/tasks-bullmq/src/services/bullmq.ts` builds the adapter definition and its `queue` token.
- `packages/tasks-bullmq/src/services/bullmq-tasks.ts` implements the adapter.

Main exports: `bullMqTasks`, `BullMqTasks`, and the BullMQ adapter types.

Tests: `packages/tasks-bullmq/test`; the live tests need `EFKIT_TEST_REDIS_URL`.

## @efkit/tasks-agenda

Purpose: Agenda adapter for tasks over an application-supplied Agenda backend.

Entrypoint: `.`.

Key files:

- `packages/tasks-agenda/src/services/agenda.ts` builds the adapter definition and its `agenda` token.
- `packages/tasks-agenda/src/services/agenda-tasks.ts` implements the adapter.

Main exports: `agendaTasks`, `AgendaTasks`, and the Agenda adapter types.

Tests: `packages/tasks-agenda/test`; the live tests need `EFKIT_TEST_MONGODB_URI`.

## @efkit/schema-cli

Purpose: headless CLI generation of HTTP and tRPC OpenAPI, gRPC proto, messaging AsyncAPI and GraphQL SDL.

Entrypoint: `.`.

Key files:

- `packages/schema-cli/src/decorators/use-schema-cli.ts` registers the command.
- `packages/schema-cli/src/generators/` contains declaration-based generators.

Main exports: `UseSchemaCli` and generator types.

Tests: `packages/schema-cli/test`.

## @efkit/logger

Purpose: backend-independent Effect logger adapters, Layers and module/decorator composition.

Entrypoint: `.`.

Key files:

- `packages/logger/src/logger.module.ts` registers logging.
- `packages/logger/src/decorators/use-logger.ts` attaches logging.
- `packages/logger/src/lib/is-layer.ts` distinguishes Layer bindings.

Main exports: `LoggerModule`, `UseLogger`, `LoggerAdapter`, `LoggerAdapterDefinition`, and the logger types.

Tests: `packages/logger/test`.

## @efkit/logger-pino

Purpose: Pino adapter for Effect logging.

Entrypoint: `.`.

Key files:

- `packages/logger-pino/src/services/pino-logger.ts` builds the Pino logger.
- `packages/logger-pino/src/services/pino-adapter.ts` provides the adapter definition.

Main exports: `pinoAdapter`, `makePinoLogger`.

Tests: `packages/logger-pino/test`.

## @efkit/logger-consola

Purpose: Consola adapter for Effect logging.

Entrypoint: `.`.

Key files:

- `packages/logger-consola/src/services/consola-logger.ts` builds the Consola logger.
- `packages/logger-consola/src/services/consola-adapter.ts` provides the adapter definition.

Main exports: `consolaAdapter`, `makeConsolaLogger`.

Tests: `packages/logger-consola/test`.

## apps/efkit

Purpose: the `@efkit/create` scaffolding application and client type generator.
See `apps/efkit/README.md` for local binaries, templates and commands.

Tests: `apps/efkit/test`.

## apps/benchmark

Purpose: private development benchmarks for framework and transport critical paths.

Key files:

- `apps/benchmark/suite/run.ts`, `apps/benchmark/suite/workload.ts`, and the other `suite` files run the comparisons.
- `apps/benchmark/bench/selector.ts`, `apps/benchmark/bench/stage.ts`, and `apps/benchmark/bench/profile.ts` hold isolated microbenches.
- `apps/benchmark/REPORT.md` records measured results.
- `apps/benchmark/README.md` documents the workloads.

Tests: no test files. The `package.json` `test` script runs the suite in verify mode, and the root `benchmark:verify` command runs it.

## apps/example-cli

Purpose: the canonical small application. It composes a real service Layer with validated configuration and a greeting command that its own `CliModule` runs after readiness.

Key files:

- `apps/example-cli/src/main.ts` and `apps/example-cli/src/app.ts` are the entrypoint and composition root.
- `apps/example-cli/src/config/application.ts` supplies app settings.
- `apps/example-cli/src/infrastructure/logging/logging.module.ts` wires the Pino logger capability, and `apps/example-cli/src/infrastructure/cli/cli.module.ts` is the application's own command runner.
- `apps/example-cli/src/modules/greeting/greeting.module.ts` composes the feature.
- `apps/example-cli/src/modules/greeting/presentation/commands/greet.commands.ts` declares the command.

Tests: `apps/example-cli/test`.

## apps/example-grpc

Purpose: a small gRPC example.

Key files:

- `apps/example-grpc/src/main.ts`, `apps/example-grpc/src/app.ts`, and `apps/example-grpc/src/cli.ts` are the entrypoints.
- `apps/example-grpc/src/modules/greeter/greeter.module.ts` composes the feature.
- `apps/example-grpc/src/modules/greeter/presentation/handlers/say-hello.handlers.ts` declares the handler.

Tests: `apps/example-grpc/test`.

## apps/example-kafka

Purpose: a Kafka consumer and publisher that share one `kafka()` adapter through `UseMessaging` and `UseClient`.

Key files:

- `apps/example-kafka/src/main.ts` and `apps/example-kafka/src/app.ts` are the entrypoint and composition root.
- `apps/example-kafka/src/cli.ts` runs `UseSchemaCli`, and `apps/example-kafka/src/config/kafka.ts` supplies the broker settings.
- `apps/example-kafka/src/modules/orders/orders.module.ts` composes the feature.
- `apps/example-kafka/src/modules/orders/presentation/handlers/order-created.handlers.ts` declares the handler.
- `apps/example-kafka/src/modules/orders/infrastructure/services/publisher.service.ts` publishes through the injected client.

Tests: `apps/example-kafka/test`.

## apps/example-protocols

Purpose: a tRPC server and a Socket.IO server in one application.

Key files:

- `apps/example-protocols/src/main.ts` and `apps/example-protocols/src/app.ts` are the entrypoint and composition root.
- `apps/example-protocols/src/cli.ts` runs `UseSchemaCli`, and `apps/example-protocols/src/config/protocols.ts` supplies the ports.
- `apps/example-protocols/src/modules/greeter/greeter.module.ts` composes the feature.
- `apps/example-protocols/src/modules/greeter/presentation/handlers/trpc-hello.handlers.ts` and `apps/example-protocols/src/modules/greeter/presentation/handlers/socket-hello.handlers.ts` declare the handlers.

Tests: `apps/example-protocols/test`.

## apps/example-uws

Purpose: an HTTP application with service keys and signal-aware shutdown over uWebSockets.js.

Key files:

- `apps/example-uws/src/main.ts` and `apps/example-uws/src/app.ts` are the entrypoint and composition root.
- `apps/example-uws/src/config/http.ts` supplies HTTP settings.
- `apps/example-uws/src/modules/greeting/greeting.module.ts` composes the feature.
- `apps/example-uws/src/modules/greeting/presentation/handlers/get-greeting.handlers.ts` and `apps/example-uws/src/modules/greeting/presentation/handlers/post-greeting.handlers.ts` declare the routes.

Tests: `apps/example-uws/test`.
