# @effex/rpc

`UseRpc({ adapter, handlers, middleware?, errorHandlers? })` serves handlers
over a protocol, the way `UseMessaging` consumes a transport. The protocol is an `RpcAdapter`: an
object with `serve(context)` that opens a listener, routes calls to the handlers through the event
bus, and closes with its scope.

```ts
@Module()
@UseRpc({ adapter: grpcServer({ address, credentials }), handlers: [SayHelloHandler] })
class GreeterModule {}
```

`adapter` is a token the module provides, or the definition a protocol returns, whose provider
`UseRpc` registers on the module. The protocols are
[`@effex/rpc-grpc`](../rpc-grpc/README.md) (`grpcServer`),
[`@effex/rpc-trpc`](../rpc-trpc/README.md) (`trpcServer`) and
[`@effex/rpc-soap`](../rpc-soap/README.md) (`soapServer`). Each also has a shorthand that takes the
server options and the handlers together: `UseGrpc`, `UseTrpc`, `UseSoap`.

`RpcLifecycle` is fixed: `guard → validate → handle → result`. Hook its stages with middleware,
the same concept as in HTTP, messaging and clients: a `@Middleware()` class with
`@OnStage(RpcLifecycle, "guard")` methods, passed as `middleware` or declared for a module or the
whole app in `EventModule` options. Handlers use the existing EventBus lifecycle and support plain
values, Promises and Effects; owner-scoped DI, error handling and drain are shared with the other
capabilities. Each handler must be a registered handler of the module that lists it.

**One listener, several modules.** Modules that select the same adapter token are served by one
adapter on one listener, and each handler keeps its owner. Provide the adapter in a module they all
import (`UseRpc({ adapter: definition, handlers: [] })` does that), then select `definition.token`.

`RpcModule.getSchemas(AppModule)` returns the documents the declarations describe, without
starting a listener or mounting a UI: gRPC returns `protoFiles`, tRPC an OpenAPI description, and
SOAP the declared WSDL. Inspection resolves dependency-free configuration factories synchronously;
it does not acquire providers.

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
Effect schema, dispatch, encode, report failures to the owner), `HostCalls` (run host callbacks
outside the lifecycle fiber and abort them on close) and `listenHttp` (listen on a loopback port and
close with the scope). Return an `RpcAdapterDefinition` (`{ token, provider, describe? }`) from a
factory, like `grpcServer`.

A server's runtime options (address, credentials, connection, port) may be `{ inject, useFactory }`
instead of an object, e.g. `grpcServer({ inject: [Config], useFactory: (config) => ({ address: config.address, credentials }) })`.
A lazy `connection` is the server instance itself: inject the server and return it. `serverProvider`
builds such a provider for a new protocol package.
