# Roadmap

Future feature work for Effex, ordered by dependency and risk. Each task is one change with its own verification. Read [ARCHITECTURE](./ARCHITECTURE.md) first.

Status: planning only. No task is started.

## Ordering rules

1. Task 0 lands first. Every other task configures a module, so lazy options must exist before the transportation contract and the client concept define their option shapes.
2. Foundations before features. The transportation contract and the client concept are one-way doors. Client, Messaging, and RPC all assume them, so they land first.
3. Converge before adding. Moving the existing transports onto the new model leaves one registration path behind shorthand decorators, so later features build on one surface without breaking callers.
4. Additive HTTP features ride the existing `HttpRequestLifecycle`. They need no new execution model.
5. Data and reliability capabilities come last. Each is independent.

## Decisions taken now

These settle the forks left open in the concept list.

- Email uses the middleware option. It composes with `@UseMiddleware`, is replaceable by id, and needs no new composition primitive. The chain form already exists as `createChainHandler` from `@effex/events/chain`, so shipping it again as the email API would duplicate a mechanism.
- Health is a thin in-repo implementation of the Terminus idea. It becomes route handlers plus readiness checks. Do not add a Terminus dependency. Effex is not NestJS, and one dependency for six status pages is not worth the coupling.
- Database starts with Drizzle. TypeScript-first, no decorators, no `reflect-metadata`, and types derive from the schema. This matches the repository rule against reflection-based DI. MikroORM is the accepted second adapter when a unit of work is needed. TypeORM conflicts with the no-reflection rule. Prisma stays optional because it needs a separate schema DSL and a codegen step.
- Tasks and queues start with BullMQ. Temporal is a separate line, not a queue. It models durable workflows, so it does not belong in the queue task.
- Lock ships an in-process implementation first, then a Redis and Redlock adapter. Most callers need mutual exclusion inside one process, and that needs no network dependency.
- GraphQL binds TypeGraphQL for resolvers and schema generation, with the provider swapped between Yoga and Apollo.
- RPC is one generic concept. gRPC, trpc, and SOAP are transportations under it.
- `@UseProvider` in the concept notes does not exist. `@effex/core` exports `UseLayer`. Keep `UseLayer` as the only provider binding name unless a later migration proves otherwise.
- Lazy module options run at composition time, not after acquisition. They may read other modules' resolved options through `inject`. They may not read acquired services. This keeps `configure` synchronous and preserves the rule that static configuration acquires no resources.
- Client and Messaging share transport infrastructure, not a concept. A producer path and a consumer path may reuse one injected connection provider, but each module registers only the capability it needs. `@UseClient` never registers consumers, subscriptions, or handler dispatch. `@UseMessaging` never requires a producer token or outbound middleware. Configuration stays minimal and independent.
- Documentation is not a product surface. Each transport module exposes a schema generation method: HTTP/OpenAPI, Messaging/AsyncAPI, RPC-gRPC/proto, and RPC-JSON/OpenAPI. No UI, no renderer swap, no docs module.

## Dependency graph

| Task                          | Depends on | Blocks        |
| ----------------------------- | ---------- | ------------- |
| 0 Lazy module options         | none       | 1, 2, 5, 6    |
| 1 Transportation contract     | 0          | 2, 3, 4, 5, 6 |
| 2 Client concept and Fetch    | 0, 1       | 3, 4, 10      |
| 3 Client middleware stages    | 2          | 10, 11        |
| 4 gRPC and Kafka clients      | 0, 1, 2    | none          |
| 5 Messaging on transportation | 0, 1       | none          |
| 6 RPC concept                 | 0, 1       | 12            |
| 7 CSRF                        | none       | none          |
| 8 Health                      | none       | none          |
| 9 SSE                         | none       | none          |
| 10 View                       | 2, 3       | 11            |
| 11 Email                      | 3, 10      | none          |
| 12 GraphQL                    | 6          | none          |
| 13 Database                   | none       | 15            |
| 14 Lock                       | none       | none          |
| 15 Tasks and queues           | 13         | 16            |
| 16 Temporal                   | 15         | none          |
| 17 CLI scaffolding            | none       | none          |

Independent of everything else: 7, 8, 9, 13, 14, 17. They can land in any order or in parallel.

## Phase 0: Module options

### Task 0: Lazy module options

Goal: every `@UseModule` accepts either static options or one lazy options factory with `inject`, so a module can derive its options from other modules' options without a hand-written wrapper module.

Why first: every later task adds options to `@UseClient`, `@UseMessaging`, `@UseRpc`, and the rest. If lazy options land after them, each new option shape needs its own lazy form. Landing it first means the option types are the only form.

Depends on: none.

One change: teach `packages/core/src/decorators/use-module.ts` to store an unresolved options descriptor, and resolve it in `packages/core/src/composition/compose.ts` before any `configure` call.

- [ ] Accept `UseModule(Module, config)` and `UseModule(Module, { useFactory, inject })`.
- [ ] Keep the visibility argument in its current position. A lazy descriptor takes the options slot.
- [ ] Resolve every lazy descriptor in dependency-first order, using the module graph that `createModuleGraph` already returns.
- [ ] Feed the resolved value into the same `configuration` map that `configure` and `graph.uses[].options` already read, so no capability module changes.
- [ ] Allow a factory to read another module's resolved options through `inject`. Reject a missing or cyclic inject with a named error, before any `configure` runs.
- [ ] Reject a factory that returns a Promise or an Effect with `TypeError`, because composition stays synchronous.
- [ ] Treat a factory error as a bootstrap failure that names the importing module and the module being imported.

Result you see: a module declared with a lazy factory receives the same options object that a static declaration would, and every existing capability module reads it with no source change.

Verification:

- [ ] Unit: `UseModule(Module, { useFactory: () => config })` produces the same graph configuration as `UseModule(Module, config)`.
- [ ] Unit: a factory with `inject: [OtherModule]` reads `OtherModule`'s resolved options, including when `OtherModule` is itself lazy.
- [ ] Unit: a cyclic inject and a Promise-returning factory each fail with a specific error.
- [ ] Live: run `pnpm example:uws` with one module switched to a lazy factory and confirm routes and payloads are unchanged.
- [ ] `pnpm check` passes with no change to the seven capability modules that read `use.options`.

Risk: the descriptor is a second option shape, and a reader can confuse it with a real options object. Counter: a branded descriptor key, and a test that a plain object with a `useFactory` field still binds as static options when it is not branded.

### Task 1: Transportation contract

Goal: one typed contract that every transport implements, with separate producer and consumer capabilities, so Client, Messaging, and RPC share infrastructure without sharing a concept.

Why now: it is the premise the rest of the roadmap assumes. Building Client, Messaging, or RPC first would bake a different shape into each.

Depends on: none.

One change: add the transportation types to `@effex/core` contracts and one normalizing helper next to `packages/core/src/providers/plan-providers.ts`.

- [ ] Keep `UseLayer` as the only provider binding name. Do not ship a `UseProvider` alias in the same wave.
- [ ] Define `Transportation` with `service` (a class or token), typed `options`, and declared capabilities.
- [ ] Model capabilities separately. A transport may expose `produce`, `consume`, `request`, or a transport-specific subset. No capability implies another.
- [ ] Allow Client and Messaging to inject the same connection provider token while registering different capabilities. Shared connection is provider state, not module coupling.
- [ ] Define the lifecycle constant each capability declares, matching the concept notes: `FetchLifecycle` has `before: ["auth", "envelope"]` and `after: ["result"]`.
- [ ] Reject malformed transportations and missing capabilities at planning time with `TypeError`, next to the existing binding checks.

Result you see: a package can declare a transportation with only the capabilities it supports. A producer-only use registers no consumer. A consumer-only use registers no producer.

Verification:

- [ ] Unit: an invalid service type, a missing options object, and a capability mismatch each throw `TypeError` during planning.
- [ ] Unit: a valid transportation plans one binding and preserves its options identity.
- [ ] Unit: a producer-only client plan does not create consumer subscriptions or handler dispatch registrations.
- [ ] `pnpm typecheck` and `pnpm lint` pass.

Risk: a contract designed for Fetch before gRPC and Kafka exist can miss a field. Counter: Task 4 proves the contract against two more transports before Task 5 relies on it.

### Task 2: Client concept and Fetch

Goal: `@UseClient` with a token, a transportation, and middleware, plus a Fetch transportation behind it. Client is producer/request only.

Why now: it is the first proof the contract carries a real transport, and outbound calls are the most requested shape.

Depends on: Task 0, Task 1.

One change: add `@effex/client` with `UseClient`, a Fetch module, and a Fetch transportation.

- [ ] `UseClient({ token?, transportation, middleware? })`.
- [ ] Omit the token when the module declares one client.
- [ ] Bind middleware through the existing attachment path.
- [ ] Implement Fetch over `EventBus.dispatch`, in the shape the concept notes show.
- [ ] Reject a second client for one token.
- [ ] Require only the producer/request capability from the transportation. Do not register consume, subscribe, or handler dispatch.
- [ ] Keep client configuration independent from messaging configuration. A module that only produces never declares handlers, codecs, or consumer groups.
- [ ] Expose a schema generation method for HTTP/OpenAPI metadata from declared route and schema metadata. Generation reads declared metadata; it does not serve a UI.

Result you see: `@UseClient` composes, and a decorated service issues a real Fetch call whose response flows through middleware. No consumer runtime starts.

Verification:

- [ ] Live: a handler calls a local HTTP endpoint through `@UseClient` and returns the parsed body.
- [ ] Unit: two clients on one token fail at bootstrap.
- [ ] Unit: an omitted token binds the single declared client.
- [ ] Unit: a client-only module plan contains no messaging consumer registration.

### Task 3: Client middleware stages

Goal: `BearerAuthMiddleware` and peers attach to client stages.

Why now: Task 2 attaches middleware, but the stages must exist before auth can be verified.

Depends on: Task 2.

One change: declare the client lifecycle constants and one auth middleware that proves the stage runs.

- [ ] Declare the client lifecycles as `as const satisfies EventLifecycle`.
- [ ] Ship a bearer auth middleware on the `auth` stage.
- [ ] Confirm stage order matches `before: ["auth", "envelope"]` and `after: ["result"]`.

Result you see: a request runs auth before envelope, and the after result stage transforms the output.

Verification:

- [ ] Live: a request without a token fails on the auth stage, and a request with one succeeds.
- [ ] Unit: stage order is auth, envelope, handle, result.

### Task 4: gRPC and Kafka clients

Goal: `@UseGrpcClient` and `@UseKafkaClient` as thin clients on the contract.

Why now: it proves the contract against two transports with different shapes before the migrations in Phase 2 depend on it.

Depends on: Task 0, Task 1, Task 2.

One change: add both client decorators and their transportations.

- [ ] `@UseGrpcClient` over the existing grpc-js connection code.
- [ ] `@UseKafkaClient` over the existing producer path in `packages/messaging-kafka`.
- [ ] No duplicate client implementation. Both call the Task 2 client path.
- [ ] Kafka client uses only the producer capability. It must not create a consumer group, subscribe to topics, or start handler dispatch.
- [ ] Allow a Kafka client and a Kafka messaging module to inject the same connection provider. The shared provider supplies connection state; the modules register different capabilities.

Result you see: outbound gRPC and Kafka calls work through one client surface. A producer-only Kafka setup never starts consumption.

Verification:

- [ ] Live: a grpc call and a kafka publish each complete through `@UseClient`.
- [ ] Unit: both expose the same stage names as Fetch.
- [ ] Unit: a Kafka client plan contains no consumer group, topic subscription, or message handler registration.
- [ ] Unit: a Kafka client and a Kafka messaging module can share one injected connection provider without either module registering the other's capability.

## Phase 2: Unification

These converge the existing transports onto one engine. They keep the current decorators as shorthands, so no caller breaks and there is still one registration path.

### Task 5: Messaging on transportation

Goal: one `@UseMessaging({ transportation })` for WebSocket, Kafka, Socket.IO, and custom transports. `UseWS` survives as a shorthand decorator that expands to it. Messaging is consumer only.

Why now: `packages/ws/src/decorators/use-ws.ts` and `packages/messaging/src/messaging.module.ts` each register handlers their own way. Two paths means two sets of bugs.

Depends on: Task 0, Task 1.

One change: rewrite `UseMessaging` around the contract, then reimplement `UseWS` as a shorthand over it.

- [ ] `@UseMessaging({ transportation, handlers })`.
- [ ] Shorthands `ws({})`, `kafka({})`, `socketio({})`.
- [ ] Socket.IO transportation added on the same contract.
- [ ] Reimplement `UseWS({ server, handlers, codec })` as `UseMessaging({ transportation: ws({ server, codec }), handlers })`.
- [ ] Keep `UseWS`'s argument checks and its factory behavior, so existing callers keep working.
- [ ] Require only the consumer capability from the transportation. Do not require a producer token, outbound publish client, or client middleware.
- [ ] Keep `onStartupStart` readiness and drain behavior in `MessagingModule`.
- [ ] Allow a messaging module and a client module to inject the same connection provider. Shared provider is allowed; shared module concept is not.
- [ ] Expose a schema generation method that returns AsyncAPI data from declared messaging metadata. Generation reads channels and payload schemas; it does not serve a UI.
- [ ] Migrate `apps/example-uws` to `@UseMessaging` to prove the long form, and keep one example on `UseWS` to prove the shorthand.

Result you see: one engine serves every message transport. `UseWS` still composes exactly as before, and it now resolves to the same registration path as `@UseMessaging`. A consumer-only module never registers a producer.

Verification:

- [ ] Live: a WebSocket frame and a Kafka record both dispatch through `@UseMessaging`.
- [ ] Unit: `UseWS` and the equivalent `UseMessaging({ transportation: ws(...) })` produce the same handler registrations and the same lifecycle.
- [ ] Unit: a `UseWS` argument error still throws the same `TypeError` it throws today.
- [ ] Unit: a messaging-only module plan contains no client publish registration.
- [ ] Unit: a Kafka client and a Kafka messaging module can share one injected connection provider while each registers only its own capability.
- [ ] `pnpm check` passes with the example migrated.

Risk: this is the largest convergence in the roadmap. Counter: land it alone, with no other task in the same change.

### Task 6: RPC concept

Goal: one `@UseRpc({ namespace, transportation, handlers })` with `grpc({})`, `trpc({})`, and `soap({})`. `UseGrpc` survives as a shorthand decorator that expands to it.

Why now: converging `UseGrpc` after Messaging keeps the two migrations from colliding on `EventModule` registration.

Depends on: Task 0, Task 1.

One change: add `@effex/rpc`, register gRPC as its first transportation, and reimplement `UseGrpc` as a shorthand over it.

- [ ] `@UseRpc` with a namespace and handlers.
- [ ] gRPC transportation reusing `packages/grpc/src/protobuf/compile-plan.ts`.
- [ ] trpc and SOAP transportations after gRPC proves the shape.
- [ ] Reimplement `UseGrpc` as `UseRpc({ namespace, transportation: grpc({}) })`, keeping its current options and validation.
- [ ] Keep reply encoding at the transport boundary.
- [ ] Expose a schema generation method for each RPC transport shape: gRPC/proto and RPC-JSON/OpenAPI. Generation reads declared metadata; it does not serve a UI.

Result you see: one RPC decorator over gRPC, with trpc and SOAP available as swappable transportations. `UseGrpc` still composes, and it resolves to the same registration path as `@UseRpc`.

Verification:

- [ ] Live: a gRPC unary call through `@UseRpc` returns the same reply the old example returns.
- [ ] Unit: `UseGrpc` and the equivalent `UseRpc({ transportation: grpc(...) })` produce the same registrations.
- [ ] Unit: two transportations for one namespace fail at bootstrap.
- [ ] Unit: schema generation returns proto or OpenAPI data without mounting routes or rendering UI.

## Phase 3: HTTP surface

Each of these attaches to `HttpRequestLifecycle` or adds one new capability. None needs a new execution model.

### Task 7: CSRF

Depends on: none. One change: a CSRF middleware on the `guard` stage, replacing by id.

- [ ] Token issue and verify middleware.
- [ ] Attachment id so an app can replace it like `HttpMiddlewareId`.
- [ ] Safe-method exemption for GET and HEAD.

Result: a POST without a valid token fails on the guard stage, and a GET is unaffected.

Verification: live request both ways. Unit: a replaced middleware keeps the route contract.

### Task 8: Health

Depends on: none. One change: a health module that registers route handlers plus a readiness check.

- [ ] `/health/live` returns without touching providers.
- [ ] `/health/ready` reads `ApplicationReadiness`.
- [ ] A check registry for user-supplied probes.

Result: live returns 200, ready returns 503 while a probe fails and 200 once it passes.

Verification: live with a probe forced to fail, then to pass. Unit: readiness does not start providers.

### Task 9: SSE

Depends on: none. One change: `@Sse` on top of the HTTP route decorators.

- [ ] `@Sse({ interval })` alongside `@Get`.
- [ ] An async generator handler streams events.
- [ ] Cancellation closes the stream when the client disconnects.

Result: a client receives one event per interval and the connection closes on abort.

Verification: live against the uWS example. Unit: no write occurs after cancellation.

### Task 10: View

Depends on: Task 2, Task 3. One change: a rendering middleware that returns an HTTP response.

- [ ] `@View(Component)` attaches a render middleware.
- [ ] React rendering happens in the response path, not in the handler.
- [ ] Keep React out of core and out of the non-view packages.

Result: a route returns rendered HTML while its handler still returns plain data.

Verification: live route returns HTML. Unit: a handler returning data is unchanged.

### Task 11: Email

Depends on: Task 3, Task 10. One change: middleware that turns a handler result into a rendered message and sends it.

- [ ] `@UseMiddleware` renders the template component.
- [ ] A send middleware per provider, starting with one.
- [ ] Providers swap like transportations.

Result: a register route sends the rendered email once, and the handler still returns its normal result.

Verification: live against a captured transport. Unit: a failing provider does not fail the HTTP response.

### Task 12: GraphQL

Depends on: Task 6. One change: `@UseGraphql` with a resolver list and a swappable provider.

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

Depends on: none. Prefer landing after Tasks 1, 2, 5, and 6 stabilize so generated APIs match the converged runtime.

One change: add a tooling package for scaffolding and schema generation. Keep runtime `@effex/cli` focused on command execution; scaffolding may reuse it, but it ships as developer tooling. Scaffolding is opinionated to the Vite+ and Oxc stack used by this repo: Vite+, Oxlint, Oxfmt, tsdown/ts config conventions, and `@effex/config` architecture profiles.

- [ ] `pnpx create effex` bootstraps a minimal app with package manager and runtime prompts, using the Vite+ and Oxc stack and Effex config defaults.
- [ ] Generated projects extend `@effex/config` tsconfig and oxlint profiles, and wire the architecture configs in `packages/config` (including `packages/config/architecture.js` and `packages/config/architecture-boundaries.js`) through the selected `oxlint` profile (`packages/config/oxlint.app.js`, `packages/config/oxlint.module.js`, or `packages/config/oxlint.tooling.js`) instead of hand-rolled lint rules.
- [ ] `pnpx effex module:add <name>` creates `src/modules/<name>/<name>.module.ts` in the Effex project structure.
- [ ] `module:add` asks for service/transportation: `http | rpc | graphql | messaging | task | plain`.
- [ ] `rpc | messaging` ask for transportation. A custom choice generates a non-implemented transportation scaffold with an explicit interface and TODO implementation.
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

- The transportation contract fits trpc and SOAP. Only Fetch, gRPC, and Kafka prove it before Task 6.
- The 2-shorthand form for Client. The notes show one client, so the multi-client case is a guess.
- Provider-swap ergonomics for GraphQL and Email. Each needs a prototype before its task starts.
- Whether the queue and Temporal contracts share shape. Task 15 and Task 16 may merge or split.
- Whether a shorthand such as `UseWS` or `UseGrpc` can carry every option the long form accepts. If not, the shorthand keeps a documented subset and the long form owns the rest.
- The exact capability split for transports that can both produce and consume. The contract must allow sharing a connection provider without forcing either capability to register.
