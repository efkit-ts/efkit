# @efkit/rpc

[![npm](https://img.shields.io/npm/v/@efkit/rpc/alpha)](https://www.npmjs.com/package/@efkit/rpc)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/rpc/rpc)

`UseRpc({ adapter, handlers, middleware?, errorHandlers? })` serves handlers
over a protocol, the way `UseMessaging` consumes a transport. The protocol is an `RpcAdapter`: an
object with `serve(context)` that prepares the protocol and its scoped resources. Some adapters
open their own listener; HTTP adapters register handlers on the shared HTTP server.

```ts
@Module()
@UseRpc({ adapter: grpcServer({ address, credentials }), handlers: [SayHelloHandler] })
class GreeterModule {}
```

`adapter` is a token the module provides, or the definition a protocol returns, whose provider
`UseRpc` registers on the module. The protocols are
[`@efkit/rpc-grpc`](../rpc-grpc/README.md) (`grpcServer`),
[`@efkit/rpc-trpc`](../rpc-trpc/README.md) (`trpcServer`),
[`@efkit/rpc-jsonrpc`](../rpc-jsonrpc/README.md) (`jsonRpcServer`), and the
[`@efkit/graphql`](../../graphql/graphql/README.md) Yoga and Apollo adapters. The gRPC, tRPC and JSON-RPC packages have shorthands that take the
server options and the handlers together: `UseGrpc`, `UseTrpc`, `UseJsonRpc`.

`RpcLifecycle` is fixed: `guard → validate → handle → result`. Hook its stages with middleware,
the same concept as in HTTP, messaging and clients: a `@Middleware()` class with
`@OnStage(RpcLifecycle, "guard")` methods, passed as `middleware` or declared for a module or the
whole app in `EventModule` options. Handlers use the existing EventBus lifecycle and support plain
values, Promises and Effects; owner-scoped DI, error handling and drain are shared with the other
capabilities. Each handler must be a registered handler of the module that lists it.

**One listener, several modules.** Modules that select the same adapter token are served by one
adapter on one listener, and each handler keeps its owner. Provide the adapter in a module they all
import (`UseRpc({ adapter: definition, handlers: [] })` does that), then select `definition.token`.

[`@efkit/schema-cli`](../../extensions/schema-cli/README.md) generates gRPC proto, tRPC
OpenAPI and JSON-RPC OpenRPC documents from declarations without starting a listener or
mounting a UI.

## Writing an adapter

```ts
class MyAdapter implements RpcAdapter {
  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    // registrations: [{ owner, handlers }]; read declarations from `metadata`, dispatch on `bus`.
    // Return an Effect, scoped to the listener, whose value runs until the listener fails.
  }
}
```

`@efkit/rpc` also exports `HostCalls`, which the protocols share: it runs host callbacks
outside the lifecycle fiber and abort them on close. Return an `RpcAdapterDefinition` (`{ token, provider, protocol }`) from a
factory, like `grpcServer`.

A protocol's runtime options are a value or a generator that reads what it needs,
e.g. `grpcServer(function* () { return { address: (yield* serviceKey(Config)).address, credentials } })`.
A generator may return the server instance itself as `connection`. `serverProvider`
builds such a provider for a new protocol package.
