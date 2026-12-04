# Roadmap

Future feature work for Effex, ordered by dependency and risk. Each task is one change with its own verification. Read [ARCHITECTURE](./ARCHITECTURE.md) first.

## Ordering rules

1. Build on the existing `HttpRequestLifecycle` for additive HTTP features.

## Decisions taken now

- Database requires TypeORM and Drizzle adapters. TypeORM is an important
  third-party integration: its host may initialize `reflect-metadata`, while
  Effex-built libraries never require or initialize it for their own execution.
  `@effex/mikro-orm` provides scoped MikroORM units of work independently of
  that future contract.
- Tasks and queues support in-process, BullMQ and Agenda adapters.
- RPC registers server adapters for gRPC and tRPC. Outbound clients use separate contracts and packages.
- `@effex/rpc` owns `RpcLifecycle`, which is fixed (`guard`, `validate`, `result`). `UseRpc({ adapter, handlers, middleware })` selects an `RpcAdapter` the way `UseMessaging` does; `UseGrpc` and `UseTrpc` are the shorthands. Modules that select one adapter token share one listener.
- Use `UseLayer` from `@effex/core` for provider bindings.
- Client and Messaging have separate adapter contracts: `UseClient` handles outbound calls and `UseMessaging` registers consumers.
- One adapter class offers both directions as capability interfaces (`MessagingAdapter`, `ClientAdapter`) over one shared connection. `UseMessaging` consumes through it and `UseClient({ token, adapter })` publishes through it; each side connects on first use, so a publish-only app never opens a consumer. The outbound side lives in the client packages: `@effex/client` owns the publishing abstractions (`MessagingClient`, `MessagingCodec`, `JsonMessageCodec`, `messagingClient`) and `@effex/client-kafka` the Kafka adapter, and the messaging package (`@effex/messaging-kafka`) builds its adapter on it, so publish-only apps install `@effex/client` and `@effex/client-kafka` only. A client with no messaging side (gRPC) keeps its own `@effex/client-grpc`.
- `connection` accepts a driver instance or a `Token` that resolves through owner-scoped DI. Adapters share the resolved instance only when the app explicitly supplies it. One Kafka adapter connects its producer and consumer lazily, each on first use, over the connection it was given.
- Every capability has a lifecycle and takes the same options: `handlers` for the inbound side and `middleware` for any side. A client has middleware only (`ClientLifecycle`: `auth`, `envelope`, `handle`, `result`). Middleware is one concept everywhere: a class whose `@OnStage` methods hook lifecycle stages.
- Every `UseClient` registration requires an injection token. Distinct tokens allow several clients in one module; duplicate tokens fail bootstrap.
- Messaging uses `@OnMessage("name")`, a wrapper of `On("messaging:name")`. All inbound transports share that namespace. Each registration selects only its configured handlers; transport prefixes never select modules.
- Documentation is not a product surface, and schema generation is not the modules' job. Modules declare metadata; `@effex/schema-cli` emits OpenAPI, AsyncAPI, proto or GraphQL SDL headlessly, and the `effex` application turns schemas into client types. No UI, renderer swap, or docs module.

## Dependency graph

The table lists direct requirements.

| Task        | Depends on | Blocks |
| ----------- | ---------- | ------ |
| 13 Database | none       | none   |

## Data and reliability

### Task 13: Database

Depends on: none. Provide one Effex database contract with required TypeORM and Drizzle adapters.

- [ ] A database contract the app adapts to.
- [ ] TypeORM adapter using a host-configured data source; the host owns any
      `reflect-metadata` initialization required by TypeORM.
- [ ] Drizzle adapter with scoped connection acquisition through `useEffect`.
- [ ] Transactions tied to the request scope.
- [ ] Document TypeORM's third-party reflection boundary and keep Effex-built
      libraries reflection-free.
- [ ] Add the database choice to `effex module:add`.

Result: a route reads and writes through the contract and the connection closes with the request scope.

Verification: live requests through both adapters against real databases. Unit:
acquisition failure releases the scope and TypeORM setup remains host-owned.

## What stays unproven

- Which driver instances can safely be shared between roles. Sharing a KafkaJS factory does not imply sharing a producer, consumer, or physical socket.
