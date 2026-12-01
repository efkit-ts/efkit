# @effex/rpc

`UseRpc({ namespace, server, handlers, lifecycle?, errorHandlers?, defaultErrorHandler? })`
registers an RPC-specific server definition. Namespace duplicates fail composition
before any resource opens. RPC owns registration and scoped startup; protocol
packages own their declarations, schemas and serving.

`RpcLifecycle` belongs to this package and defaults to
`guard → validate → handle → result`. Protocol definitions do not choose the
lifecycle. Each registration can supply its own stage order:

```ts
import { Module } from "@effex/core";
import { RpcLifecycle, UseRpc } from "@effex/rpc";

const lifecycle = {
  before: ["guard", "auth", "validate"],
  after: RpcLifecycle.after,
} as const;

@Module()
@UseRpc({ namespace: "greeter", server, handlers: [Hello], lifecycle })
class GreeterModule {}
```

Declare custom middleware with `OnStage(lifecycle, "auth")` and attach it to a
handler with `UseMiddleware`, or declare it for the module in the `middleware`
option of `EventModule`. Lifecycle matching keeps object identity; another module's
override does not change this registration. gRPC keeps its built-in payload
decoder bound to the selected lifecycle and requires `validate` before the
handler. SOAP and tRPC retain their protocol-boundary schema validation.

Adapters include [`@effex/rpc-grpc`](../rpc-grpc/README.md),
[`@effex/rpc-trpc`](../rpc-trpc/README.md) and
[`@effex/rpc-soap`](../rpc-soap/README.md).

`RpcModule.getSchemas(AppModule)` returns declaration-derived documents without
starting listeners or mounting documentation UI. gRPC returns `protoFiles`, tRPC
returns an OpenAPI description, and SOAP returns the declared WSDL.
Inspection resolves dependency-free configuration factories synchronously; it
does not acquire providers. A factory needing DI must instead capture explicit
values in a zero-dependency factory when used for inspection.

Handlers use the existing EventBus lifecycle and support ordinary values,
Promises and Effects. Owner-scoped DI, middleware, error handling and drain are
shared with other event capabilities. No universal transport interface lives in core.
