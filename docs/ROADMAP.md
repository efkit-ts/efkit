# Roadmap

Future feature work for Effex, ordered by dependency and risk. Each task is one change with its own verification. Read [ARCHITECTURE](./ARCHITECTURE.md) first.

## Ordering rules

1. Define outbound client contracts separately from inbound consumer and RPC server contracts.
2. Prove each role against its protocol. Shared connection providers do not imply shared adapter interfaces or package dependencies.
3. Build on the existing `HttpRequestLifecycle` for additive HTTP features. They need no new execution model.
4. Database and Lock can start independently. Queues follow Database, and Temporal follows Queues.

## Decisions taken now

These settle the forks left open in the concept list.

- Database starts with Drizzle. TypeScript-first, no decorators, no `reflect-metadata`, and types derive from the schema. This matches the repository rule against reflection-based DI. MikroORM is the accepted second adapter when a unit of work is needed. TypeORM conflicts with the no-reflection rule. Prisma stays optional because it needs a separate schema DSL and a codegen step.
- Tasks and queues start with BullMQ. Temporal is a separate line, not a queue. It models durable workflows, so it does not belong in the queue task.
- Lock ships an in-process implementation first, then a Redis and Redlock adapter. Most callers need mutual exclusion inside one process, and that needs no network dependency.
- GraphQL binds TypeGraphQL for resolvers and schema generation, with the provider swapped between Yoga and Apollo.
- RPC registers server adapters for gRPC, tRPC, and SOAP. Outbound clients use separate contracts and packages.
- `@effex/rpc` owns `RpcLifecycle`. `UseRpc` and `UseGrpc` accept per-module lifecycle overrides; protocol adapters do not choose the lifecycle. gRPC retains `GrpcLifecycle` as an alias and binds payload validation to the selected lifecycle.
- `@UseProvider` in the concept notes does not exist. `@effex/core` exports `UseLayer`. Keep `UseLayer` as the only provider binding name unless a later migration proves otherwise.
- Client and Messaging have separate adapter contracts. `@UseClient` never registers consumers, subscriptions, or handler dispatch. Modern `@UseMessaging` requires no publisher or client token.
- One adapter class offers both directions as capability interfaces (`MessagingAdapter`, `ClientAdapter`) over one shared connection. `UseMessaging` consumes through it and `UseClient({ token, adapter })` publishes through it; each side connects on first use, so a publish-only app never opens a consumer. The outbound side lives in the client package (`@effex/client-kafka`), and the messaging package (`@effex/messaging-kafka`) builds its adapter on it, so publish-only apps install `@effex/client` and `@effex/client-kafka` only. A client with no messaging side (gRPC) keeps its own `@effex/client-grpc`.
- `connection` accepts a driver instance or a `Token` that resolves through owner-scoped DI. Adapters share the resolved instance only when the app explicitly supplies it. One Kafka adapter connects its producer and consumer lazily, each on first use, over the connection it was given.
- Every capability has a lifecycle and takes the same options: `handlers` for the inbound side and `middleware` for any side. A client has middleware only (`ClientLifecycle`: `auth`, `envelope`, `handle`, `result`). Middleware is one concept everywhere: a class whose `@OnStage` methods hook lifecycle stages.
- Every `UseClient` registration requires an injection token. Distinct tokens allow several clients in one module; duplicate tokens fail bootstrap.
- Messaging uses `@OnMessage("name")`, a wrapper of `On("messaging:name")`. All inbound transports share that namespace. Each registration selects only its configured handlers; transport prefixes never select modules.
- Documentation is not a product surface. Each transport module exposes a schema generation method: HTTP/OpenAPI, Messaging/AsyncAPI, RPC-gRPC/proto, and RPC-JSON/OpenAPI. No UI, no renderer swap, no docs module.

## Dependency graph

The table lists direct requirements. In the diagram, solid arrows are requirements
and dashed arrows show preferred landing order.

| Task                              | Depends on | Blocks |
| --------------------------------- | ---------- | ------ |
| 1 Role-specific adapter contracts | none       | 2, 4   |
| 2 Client concept and Fetch        | 1          | 3, 4   |
| 3 Client middleware stages        | 2          | none   |
| 4 gRPC and Kafka clients          | 1, 2       | none   |
| 5 OpenAPI generation              | none       | none   |
| 12 GraphQL                        | none       | none   |
| 13 Database                       | none       | 15     |
| 14 Lock                           | none       | none   |
| 15 Tasks and queues               | 13         | 16     |
| 16 Temporal                       | 15         | none   |
| 17 CLI scaffolding                | none       | none   |

```mermaid
flowchart LR
  T1["1 Role-specific adapter contracts"]
  T2["2 Client concept and Fetch"]
  T3["3 Client middleware stages"]
  T4["4 gRPC and Kafka clients"]
  T5["5 OpenAPI generation"]
  T12["12 GraphQL"]
  T13["13 Database"]
  T14["14 Lock"]
  T15["15 Tasks and queues"]
  T16["16 Temporal"]
  T17["17 CLI scaffolding"]

  T1 --> T2
  T2 --> T3
  T1 --> T4
  T2 --> T4
  T13 --> T15
  T15 --> T16
  T1 -.-> T17
  T2 -.-> T17
```

## Phase 1: Adapter contracts and clients

Done so far: `UseClient` with explicit tokens and the adapter form, the client lifecycle and middleware, `@effex/client-fetch`, and `@effex/client-kafka` sharing one connection with `@effex/messaging-kafka`. What remains:

### Task 1: Role-specific adapter contracts

Goal: separate outbound client, inbound messaging consumer, and RPC server contracts. Each adapter exposes only its role's operations.

Depends on: none.

- [ ] Reject malformed adapter definitions and unsupported roles with named errors.

Risk: a generic operation can hide protocol requirements. Counter: keep protocol methods typed and verify acquisition and disposal independently for each role.

### Task 2: Client concept and Fetch

Goal: `@UseClient` with an explicit injection token and outbound client adapter, plus Fetch and client middleware.

Depends on: Task 1.

Verification:

- [ ] Live: a handler calls a local HTTP endpoint through `@UseClient` and returns the parsed body.

### Task 3: Client middleware stages

Goal: `BearerAuthMiddleware` and peers attach to client stages.

Depends on: Task 2.

- [ ] Ship a bearer auth middleware on the `auth` stage.

Verification:

- [ ] Live: a request without a token fails on the auth stage, and a request with one succeeds.

### Task 4: gRPC and Kafka clients

Goal: `@UseGrpcClient` and `@UseKafkaClient` as thin clients on the contract.

Depends on: Task 1, Task 2.

- [ ] `@effex/client-grpc` provides the outbound gRPC adapter without depending on `@effex/rpc-grpc`.
- [ ] Optional `UseGrpcClient` and `UseKafkaClient` shorthands use the same explicit-token registration path.
- [ ] No duplicate client implementation. Both call the Task 2 client path.

Verification:

- [ ] Live: a grpc call and a kafka publish each complete through `@UseClient`.
- [ ] Unit: both expose the same stage names as Fetch.

## Phase 3: HTTP surface and GraphQL

These attach to existing registrations and `EventModule`. None needs a new execution model.

### Task 5: OpenAPI generation

Depends on: none. One change: a schema generation method for HTTP, next to the existing AsyncAPI one in `@effex/schema`. It is server-side: a client consumes a contract and does not describe one.

- [ ] Generate an OpenAPI 3.1 document from declared route and schema metadata. Generation reads declared metadata; it does not serve a UI.

Result: a module that uses HTTP returns its OpenAPI document without mounting a UI.

Verification: unit: a module with routes and schemas yields the expected document.

### Task 12: GraphQL

Depends on: none. Builds on the existing RPC registration. One change: `@UseGraphql` with a resolver list and a swappable provider.

- [ ] Schema generated from resolvers through TypeGraphQL.
- [ ] `YogaProvider` and `ApolloProvider`.
- [ ] Handlers still dispatch through `EventModule`.
- [ ] Expose a schema generation method that returns the GraphQL schema string or document. Generation reads resolvers; it does not serve a UI.

Result: a query resolves through the Effex lifecycle and the provider can be swapped without changing resolvers.

Verification: live query both providers. Unit: resolvers are validated at bootstrap. Unit: schema generation returns SDL without mounting a playground.

## Phase 4: Data and reliability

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

## Phase 5: Developer tooling

### Task 17: CLI scaffolding

Goal: scaffold Effex apps and modules with a dedicated tooling CLI, and generate schemas from modules that already declare the supporting capability.

Why now: after the runtime concepts settle, generated code becomes a compatibility surface. The CLI should follow the module boundaries, not invent new ones.

Depends on: none. Prefer landing after Tasks 1 and 2 stabilize so generated APIs match the converged runtime.

One change: add a tooling package for scaffolding and schema generation. Keep runtime `@effex/cli` focused on command execution; scaffolding may reuse it, but it ships as developer tooling. Scaffolding is opinionated to the Vite+ and Oxc stack used by this repo: Vite+, Oxlint, Oxfmt, tsdown/ts config conventions, and `@effex/config` architecture profiles.

- [ ] `pnpx create effex` bootstraps a minimal app with package manager and runtime prompts, using the Vite+ and Oxc stack and Effex config defaults.
- [ ] Generated projects extend `@effex/config` tsconfig and oxlint profiles, and wire the architecture configs in `packages/config` (including `packages/config/architecture.js` and `packages/config/architecture-boundaries.js`) through the selected `oxlint` profile (`packages/config/oxlint.app.js`, `packages/config/oxlint.module.js`, or `packages/config/oxlint.tooling.js`) instead of hand-rolled lint rules.
- [ ] `pnpx effex module:add <name>` creates `src/modules/<name>/<name>.module.ts` in the Effex project structure.
- [ ] `module:add` asks for capability: `http | client | rpc | graphql | messaging | task | plain`.
- [ ] `client`, `rpc`, and `messaging` ask for a role-specific adapter. A custom choice generates an explicit interface and TODO implementation.
- [ ] `graphql` asks for provider: `apollo | yoga`.
- [ ] `task` asks for queue/workflow service: `bullmq | agenda | temporal | custom`.
- [ ] `pnpx effex feature:add <feature> --module <name|name.module|NameModule>` adds an Effex feature to an existing module. Example: `feature:add http --module user` adds the HTTP feature to the user module.
- [ ] `feature:add` uses an explicit support matrix. Unsupported feature/module pairs fail with an actionable error.
- [ ] `pnpx effex schema:generate <schema-type> --module <module>` generates schema output for that module.
- [ ] `schema-type` supports `openapi | proto | asyncapi | graphql`.
- [ ] `schema:generate` fails when the target module does not use a capability that supports the requested schema type. The error names the missing capability and the supported schema types for that module.
- [ ] Schema generation calls module-owned generation methods. No UI, no renderer, no docs server.

Result you see: a developer can bootstrap an app, add a module, attach a feature, and generate a schema from the module that owns that capability.

Verification:

- [ ] Live: a generated app typechecks; `module:add` produces a compile-ready module; `feature:add http --module user` patches the user module.
- [ ] Unit: custom transport scaffolds compile and fail only through explicit TODO/NotImplemented methods.
- [ ] Unit: unsupported `feature:add` and unsupported `schema:generate` combinations return actionable errors.
- [ ] Unit: `schema:generate openapi --module user` fails when `user` has no HTTP/OpenAPI-capable feature.

Risk: scaffolding can freeze unstable APIs into templates. Counter: keep templates thin, generate from capability matrices, and land this after the core transport/client/messaging/RPC shapes settle.

## What stays unproven

- Whether the RPC server adapter contract preserves protocol-specific behavior for tRPC and SOAP.
- Whether each client shorthand accepts every option of the explicit-token long form.
- Provider-swap ergonomics for GraphQL. It needs a prototype before its task starts.
- Whether the queue and Temporal contracts share shape. Task 15 and Task 16 may merge or split.
- Whether a shorthand such as `UseWS` or `UseGrpc` can carry every option the long form accepts. If not, the shorthand keeps a documented subset and the long form owns the rest.
- Which driver instances can safely be shared between roles. Sharing a KafkaJS factory does not imply sharing a producer, consumer, or physical socket.
