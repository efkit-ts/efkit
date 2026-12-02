# @effex/rpc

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
[`@effex/rpc-grpc`](../rpc-grpc/README.md) (`grpcServer`),
[`@effex/rpc-trpc`](../rpc-trpc/README.md) (`trpcServer`), and the
[`@effex/graphql`](../graphql/README.md) Yoga and Apollo adapters. The gRPC and tRPC packages have shorthands that take the
server options and the handlers together: `UseGrpc`, `UseTrpc`.

`RpcLifecycle` is fixed: `guard → validate → handle → result`. Hook its stages with middleware,
the same concept as in HTTP, messaging and clients: a `@Middleware()` class with
`@OnStage(RpcLifecycle, "guard")` methods, passed as `middleware` or declared for a module or the
whole app in `EventModule` options. Handlers use the existing EventBus lifecycle and support plain
values, Promises and Effects; owner-scoped DI, error handling and drain are shared with the other
capabilities. Each handler must be a registered handler of the module that lists it.

**One listener, several modules.** Modules that select the same adapter token are served by one
adapter on one listener, and each handler keeps its owner. Provide the adapter in a module they all
import (`UseRpc({ adapter: definition, handlers: [] })` does that), then select `definition.token`.

[`@effex/schema-cli`](../schema-cli/README.md) generates gRPC proto and tRPC
OpenAPI documents from declarations without starting a listener or mounting a UI.

## Writing an adapter

```ts
class MyAdapter implements RpcAdapter {
  serve({ bus, metadata, registrations, ready }: RpcServeContext) {
    // registrations: [{ owner, handlers }]; read declarations from `metadata`, dispatch on `bus`.
    // Return an Effect, scoped to the listener, whose value runs until the listener fails.
  }
}
```

`@effex/rpc` also exports what the schema-based protocols share: `schemaCall` (decode with an
Effect schema, dispatch, encode, report failures to the owner) and `HostCalls` (run host callbacks
outside the lifecycle fiber and abort them on close). Return an `RpcAdapterDefinition` (`{ token, provider, protocol }`) from a
factory, like `grpcServer`.

A protocol's runtime options may support `{ inject, useFactory }`
instead of an object, e.g. `grpcServer({ inject: [Config], useFactory: (config) => ({ address: config.address, credentials }) })`.
A lazy `connection` is the server instance itself: inject the server and return it. `serverProvider`
builds such a provider for a new protocol package.
