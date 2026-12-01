# Roadmap

Future feature work for Effex, ordered by dependency and risk. Each task is one change with its own verification. Read [ARCHITECTURE](./ARCHITECTURE.md) first.

## Ordering rules

1. Build on the existing `HttpRequestLifecycle` for additive HTTP features. They need no new execution model.
2. Database and Lock can start independently. Queues follow Database, and Temporal follows Queues.

## Decisions taken now

These settle the forks left open in the concept list.

- Database starts with Drizzle. TypeScript-first, no decorators, no `reflect-metadata`, and types derive from the schema. This matches the repository rule against reflection-based DI. MikroORM is the accepted second adapter when a unit of work is needed. TypeORM conflicts with the no-reflection rule. Prisma stays optional because it needs a separate schema DSL and a codegen step.
- Tasks and queues start with BullMQ. Temporal is a separate line, not a queue. It models durable workflows, so it does not belong in the queue task.
- Lock ships an in-process implementation first, then a Redis and Redlock adapter. Most callers need mutual exclusion inside one process, and that needs no network dependency.
- GraphQL binds TypeGraphQL for resolvers and schema generation, with the provider swapped between Yoga and Apollo.
- RPC registers server adapters for gRPC, tRPC, and SOAP. Outbound clients use separate contracts and packages.
- `@effex/rpc` owns `RpcLifecycle`, which is fixed (`guard`, `validate`, `result`). `UseRpc({ adapter, handlers, middleware })` selects an `RpcAdapter` the way `UseMessaging` does; `UseGrpc`, `UseTrpc` and `UseSoap` are the shorthands. Modules that select one adapter token share one listener.
- `@UseProvider` in the concept notes does not exist. `@effex/core` exports `UseLayer`. Keep `UseLayer` as the only provider binding name unless a later migration proves otherwise.
- Client and Messaging have separate adapter contracts. `@UseClient` never registers consumers, subscriptions, or handler dispatch. Modern `@UseMessaging` requires no publisher or client token.
- One adapter class offers both directions as capability interfaces (`MessagingAdapter`, `ClientAdapter`) over one shared connection. `UseMessaging` consumes through it and `UseClient({ token, adapter })` publishes through it; each side connects on first use, so a publish-only app never opens a consumer. The outbound side lives in the client packages: `@effex/client` owns the publishing abstractions (`MessagingClient`, `MessagingCodec`, `JsonMessageCodec`, `messagingClient`) and `@effex/client-kafka` the Kafka adapter, and the messaging package (`@effex/messaging-kafka`) builds its adapter on it, so publish-only apps install `@effex/client` and `@effex/client-kafka` only. A client with no messaging side (gRPC) keeps its own `@effex/client-grpc`.
- `connection` accepts a driver instance or a `Token` that resolves through owner-scoped DI. Adapters share the resolved instance only when the app explicitly supplies it. One Kafka adapter connects its producer and consumer lazily, each on first use, over the connection it was given.
- Every capability has a lifecycle and takes the same options: `handlers` for the inbound side and `middleware` for any side. A client has middleware only (`ClientLifecycle`: `auth`, `envelope`, `handle`, `result`). Middleware is one concept everywhere: a class whose `@OnStage` methods hook lifecycle stages.
- Every `UseClient` registration requires an injection token. Distinct tokens allow several clients in one module; duplicate tokens fail bootstrap.
- Messaging uses `@OnMessage("name")`, a wrapper of `On("messaging:name")`. All inbound transports share that namespace. Each registration selects only its configured handlers; transport prefixes never select modules.
- Documentation is not a product surface. Each transport module exposes a schema generation method: HTTP/OpenAPI, Messaging/AsyncAPI, RPC-gRPC/proto, and RPC-JSON/OpenAPI. No UI, no renderer swap, no docs module.

## Dependency graph

The table lists direct requirements. In the diagram, arrows are requirements.

| Task                 | Depends on | Blocks |
| -------------------- | ---------- | ------ |
| 5 OpenAPI generation | none       | none   |
| 12 GraphQL           | none       | none   |
| 13 Database          | none       | 15     |
| 14 Lock              | none       | none   |
| 15 Tasks and queues  | 13         | 16     |
| 16 Temporal          | 15         | none   |
| 17 CLI scaffolding   | none       | none   |

```mermaid
flowchart LR
  T5["5 OpenAPI generation"]
  T12["12 GraphQL"]
  T13["13 Database"]
  T14["14 Lock"]
  T15["15 Tasks and queues"]
  T16["16 Temporal"]
  T17["17 CLI scaffolding"]

  T13 --> T15
  T15 --> T16
```

## Phase 1: HTTP surface and GraphQL

These attach to existing registrations and `EventModule`. None needs a new execution model.

### Task 5: OpenAPI generation

Depends on: none. One change: a schema generation method for HTTP, next to the existing AsyncAPI one in `@effex/schema`. It is server-side: a client consumes a contract and does not describe one.

- [ ] Generate an OpenAPI 3.1 document from declared route and schema metadata. Generation reads declared metadata; it does not serve a UI.

Result: a module that uses HTTP returns its OpenAPI document without mounting a UI. `generateApiPaths` in `@effex/client-fetch` turns that document into the `Paths` interface that `fetchApi` is typed by, so an Effex service and its Effex client share one contract.

Verification: unit: a module with routes and schemas yields the expected document.

### Task 12: GraphQL

Depends on: none. Builds on the existing RPC registration. One change: `@UseGraphql` with a resolver list and a swappable provider.

- [ ] Schema generated from resolvers through TypeGraphQL.
- [ ] `YogaProvider` and `ApolloProvider`.
- [ ] Handlers still dispatch through `EventModule`.
- [ ] Expose a schema generation method that returns the GraphQL schema string or document. Generation reads resolvers; it does not serve a UI.

Result: a query resolves through the Effex lifecycle and the provider can be swapped without changing resolvers.

Verification: live query both providers. Unit: resolvers are validated at bootstrap. Unit: schema generation returns SDL without mounting a playground.

## Phase 2: Data and reliability

### Task 13: Database

Depends on: none. One change: the Drizzle adapter behind one Effex database contract, so another ORM can implement it.

- [ ] A database contract the app adapts to.
- [ ] Drizzle implementation with scoped connection acquisition through `useEffect`.
- [ ] Transactions tied to the request scope.
- [ ] Document why TypeORM is excluded.

Result: a route reads and writes through the contract and the connection closes with the request scope.

Verification: live request against a real database. Unit: acquisition failure releases the scope.

### Task 14: Lock

Depends on: none. One change: an in-process lock plus one Redis adapter.

- [ ] A lock contract.
- [ ] In-process implementation.
- [ ] Redis and Redlock adapter.

Result: two concurrent handlers for one user run one at a time.

Verification: live concurrent requests. Unit: lock release on failure and interruption.

### Task 15: Tasks and queues

Depends on: Task 13. One change: a queue contract with BullMQ as the first adapter.

- [ ] A queue contract that does not leak BullMQ types.
- [ ] BullMQ adapter with retries and acknowledgement like messaging.
- [ ] Worker execution dispatches through `EventModule`.

Result: enqueueing from a route runs the job in a worker and records acknowledgement.

Verification: live job run. Unit: a failed job does not acknowledge.

### Task 16: Temporal

Depends on: Task 15. One change: a durable workflow contract with a Temporal adapter.

- [ ] Workflow and activity declarations.
- [ ] Reuse the queue contract where shapes match.
- [ ] Document where Temporal differs from a queue.

Result: a multi-step workflow resumes after a worker restart.

Verification: live restart mid-workflow. Unit: side effects do not repeat on resume.

## Phase 3: Developer tooling

### Task 17: CLI scaffolding

Goal: scaffold Effex apps and modules with a dedicated tooling CLI, and generate schemas and typed client contracts from modules that already declare the supporting capability.

Why now: the runtime concepts have settled, so generated code is a compatibility surface. The tooling follows the module boundaries; it invents none.

Depends on: none. Task 5 adds the HTTP/OpenAPI generator; until it lands, `openapi` resolves only for tRPC. Task 12, 13, 15 and 16 add their `module:add` choices when they land.

One change: a tooling package for scaffolding and generation. Runtime `@effex/cli` stays focused on command execution (`UseCli`, `@Command`); the tooling may build on it but ships as developer tooling. Scaffolding is opinionated to the stack this repo uses: Vite+, Oxlint, Oxfmt, tsdown, and the `@effex/config` profiles.

What templates must follow (the settled design):

- One capability per decorator, with the same options: `handlers` for the inbound side, `middleware` for any side, `errorHandlers` for failures (first listed match wins, an unmarked handler last). No default handler and no lifecycle override.
- Transports are adapters. `UseMessaging({ adapter, handlers })`, `UseRpc({ adapter, handlers })` and `UseClient({ token, adapter })` take an adapter token or the definition a transport returns (`ws()`, `socketio()`, `kafka()`, `grpcServer()`, `trpcServer()`, `soapServer()`, `fetchClient()`, `grpcClient()`, `kafkaClient()`). One adapter class that serves both messaging and a client is provided once and selected by token from both.
- Shorthands (`UseEvents`, `UseHttp`, `UseHealth`, `UseCli`, `UseGrpc`, `UseTrpc`, `UseSoap`) take options or `{ inject, useFactory }`. Config-driven values (ports, URLs, credentials) are scaffolded as injected, not read from `process.env` at import time.
- Extreme middleware order uses `EventPriority.FIRST` and `EventPriority.LAST`.

Scaffolding:

- [ ] `pnpx create effex` bootstraps a minimal app with package manager and runtime prompts, using the Vite+ and Oxc stack and Effex config defaults.
- [ ] Generated projects extend the `@effex/config` tsconfig and oxlint profiles (`oxlint.app.js`, `oxlint.module.js` or `oxlint.tooling.js`, which wire `architecture.js` and `architecture-boundaries.js`) instead of hand-rolled lint rules.
- [ ] `pnpx effex module:add <name>` creates `src/modules/<name>/<name>.module.ts` in the Effex project structure.
- [ ] `module:add` asks for the capability: `http | events | messaging | rpc | client | cli | health | plain`, plus `graphql | task` when Tasks 12 to 16 land.
- [ ] `messaging`, `rpc` and `client` ask for an adapter. A custom choice generates a class implementing `MessagingAdapter`, `RpcAdapter` or `ClientAdapter` whose methods throw `NotImplemented`.
- [ ] A transport with both directions (Kafka) asks once and generates one shared adapter module that both `UseMessaging` and `UseClient` select by token.
- [ ] `client` asks for the contract style: `fetch` scaffolds `fetchApi<Paths>` with a generated `Paths`; `grpc` scaffolds `grpcClient({ client })` from `proto-loader-gen-types` output.
- [ ] `pnpx effex feature:add <feature> --module <name|name.module|NameModule>` adds a capability to an existing module. Example: `feature:add http --module user`.
- [ ] `feature:add` uses an explicit support matrix. Unsupported feature/module pairs fail with an actionable error.

Generation:

- [ ] `pnpx effex schema:generate <schema-type> --module <module>` writes the module's schema.
- [ ] `schema-type` is `openapi | proto | wsdl | asyncapi | graphql`. Each maps to a module-owned method: `RpcModule.getSchemas` (gRPC proto, tRPC OpenAPI, SOAP WSDL), the AsyncAPI generator in `@effex/schema`, the HTTP OpenAPI generator from Task 5, and the GraphQL SDL from Task 12.
- [ ] `schema:generate` fails when the module does not use a capability that supports the requested type. The error names the missing capability and the types that module supports.
- [ ] `pnpx effex type:generate --type <openapi | protobuf> --schema <path>` writes the types a typed client needs from a schema file, so a service and its client share one contract. `openapi` writes the `Paths` interface that `fetchApi<Paths>` is typed by, through `generateApiPaths` from `@effex/client-fetch`. `protobuf` takes a `.proto` file and writes the TypeScript definitions that `grpcClient({ client })` infers from, through `proto-loader-gen-types`. An unknown `--type`, or a schema that does not parse, fails with an actionable error.
- [ ] Generation reads declared metadata. No UI, no renderer, no docs server, and no listener is opened.

Result you see: a developer can bootstrap an app, add a module, attach a capability with an adapter, and generate a schema or a typed client contract from the module that owns it.

Verification:

- [ ] Live: a generated app typechecks and starts; `module:add` produces a compile-ready module; `feature:add http --module user` patches the user module.
- [ ] Unit: a custom adapter scaffold compiles and fails only through explicit `NotImplemented` methods.
- [ ] Unit: unsupported `feature:add` and `schema:generate` combinations return actionable errors.
- [ ] Unit: `schema:generate openapi --module user` fails when `user` has no OpenAPI-capable capability.
- [ ] Unit: `schema:generate proto` on a gRPC module matches `RpcModule.getSchemas` and opens no listener.
- [ ] Unit: `type:generate --type openapi` output matches a checked-in OpenAPI fixture, and `--type protobuf` output typechecks against `grpcClient`.

Risk: scaffolding can freeze unstable APIs into templates. Counter: keep templates thin, generate them from one capability matrix, and cover every template with a compile test so an API change fails CI rather than a user's project.

## What stays unproven

- AsyncAPI to code for the async clients (`client-kafka` and other `messagingClient` facades). Prototyped with `@asyncapi/modelina` and `@asyncapi/parser` on an AsyncAPI 3 document (outside the repo, not committed):
  - It works. Each channel's message payload becomes a TypeScript interface, named from the payload `title`. Only messages reachable from an operation are generated, so the document needs a `send` operation per channel.
  - Defaults to fix: JSON Schema `enum` becomes a TS `enum` (Modelina has an option for string unions), an open object gains `additionalProperties?: Map<string, any>` unless the schema sets `additionalProperties: false`, and unnamed payloads become `AnonymousSchema_N`.
  - It costs the full AsyncAPI parser. `@effex/client-fetch` already turns JSON Schema into types in-repo (`schema-to-type.ts`, `generateApiPaths`). Reading the parsed channels, then reusing that converter, gives the same payload types without Modelina. Adopt Modelina only for formats the converter cannot read (Avro, XSD).
  - Either way the payload types are not the typed client. The missing piece is a channel map: `Channels = { "orders.created": OrderCreated; ... }` and a `MessagingClient` whose `publish` is typed by it (`destination: D`, `payload: Channels[D]`), the messaging counterpart of `fetchApi<Paths>`. Today `MessagingClient<T>` has one payload type for every destination.
  - Plan: add the `Channels`-typed facade to `@effex/client` first, then `type:generate --type asyncapi` writes `Channels` from an AsyncAPI document, with an untyped fallback when `Channels` is omitted, as `fetchApi` does.
- Provider-swap ergonomics for GraphQL. It needs a prototype before its task starts.
- Whether the queue and Temporal contracts share shape. Task 15 and Task 16 may merge or split.
- Which driver instances can safely be shared between roles. Sharing a KafkaJS factory does not imply sharing a producer, consumer, or physical socket.
