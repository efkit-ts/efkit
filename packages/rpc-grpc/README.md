# @effex/rpc-grpc

Code-first unary gRPC for Node.js, using the same event machinery as
[`@effex/http`](../http/README.md). Each RPC uses one Effex lifecycle after
`grpc-js` selects the method. Add `@effex/rpc-grpc` and `@grpc/grpc-js` to the
application. Each served handler requires `@Unary`, `@Payload` and `@Response`.

See the [runnable gRPC greeter](../../apps/example-grpc/README.md) for a complete
server, `.proto` export, and a `grpcurl` call.

```ts
import type { GrpcEventContext, GrpcEventHandler, GrpcMethod } from "@effex/rpc-grpc";
import { Module } from "@effex/core";
import { Unary, UseGrpc, defineMessage } from "@effex/rpc-grpc";
import { Payload, Response } from "@effex/schema/grpc";

const SayHello = {
  service: "greeter.v1.Greeter",
  rpc: "SayHello",
  doc: "Return a greeting.",
} satisfies GrpcMethod;

const HelloRequest = defineMessage({
  name: "HelloRequest",
  fields: { name: { number: 1, type: "string" } },
});
const HelloReply = defineMessage({
  name: "HelloReply",
  fields: { greeting: { number: 1, type: "string" } },
});

@Unary(SayHello)
@Payload(HelloRequest)
@Response(HelloReply)
class SayHelloHandler implements GrpcEventHandler<typeof HelloRequest, typeof HelloReply> {
  handle(context: GrpcEventContext<typeof HelloRequest>) {
    const { data } = context.payload;
    return { greeting: `Hello ${data.name}` };
  }
}

@Module()
@UseGrpc({ handlers: [SayHelloHandler] })
export class AppModule {}
```

The long form is `UseRpc({ namespace: "greeter", server: grpcServer(), handlers })`
from `@effex/rpc` and this package. Each namespace accepts exactly one server
registration. `UseGrpc` collects its module-owned handler groups into one
`grpc` namespace registration through `GrpcModule`, preserving the shared
listener when several feature modules use the shorthand.
`UseGrpc({ handlers, lifecycle })` overrides the lifecycle for that feature's
handlers without changing sibling modules or opening another listener.
The default is `RpcLifecycle` from `@effex/rpc`; `GrpcLifecycle`,
`GrpcMethodLifecycle` and `GrpcRequestLifecycle` remain aliases of that same
object. Custom lifecycles must retain `validate` before the handler so the
adapter can decode its payload after guards. Its decoder is automatically
rebound; custom middleware should use `OnStage` with the selected lifecycle.
`grpcServer({ address, credentials, connection })` can receive a
native `grpc.Server` or a visible DI token for it. Supplying a server transfers
its listener lifetime to this registration; Effex shuts it down once, including
rollback. Do not also dispose it in a provider. A `grpc.Client` is a distinct
outbound channel and is not accepted here. Omitting options retains the host
`GrpcServer.layer` configuration used by `UseGrpc`.

Provide the address and credentials explicitly at the entrypoint:

```ts
import { createApplication } from "@effex/app";
import { GrpcServer } from "@effex/rpc-grpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { Effect } from "effect";
import { AppModule } from "./app.module.js";

await Effect.runPromise(
  createApplication(AppModule).pipe(
    Effect.provide(
      GrpcServer.layer({
        address: "127.0.0.1:50051",
        credentials: ServerCredentials.createInsecure(),
      }),
    ),
  ),
);
```

`service` can include a protobuf package; `rpc` is the case-sensitive wire
name. `unary` defaults to `true`; streaming is not supported. The decorators
check an explicitly typed handler's request context and response type in
TypeScript, so VS Code displays mismatches without generating client code.
Incomplete declarations and duplicate RPC paths fail during module composition.

`GrpcLifecycle` runs `guard`, `validate`, the handler, then `result`.
Effex decodes the wire request in `validate` and populates
`context.payload` with `{ metadata, data }`. `metadata` is gRPC call
metadata, not a protobuf field or Effex's `context.metadata`. Handling may be
synchronous, asynchronous, or Effect-based. See the [request lifecycle
guide](../../docs/request-lifecycles.md) for middleware scoping.

## Export the contract

```ts
import { GrpcModule } from "@effex/rpc-grpc";
import { writeFile } from "node:fs/promises";
import { AppModule } from "./app.module.js";

for (const { name, content } of GrpcModule.getProtoFiles(AppModule)) {
  await writeFile(name, content);
}
```

This inspects the module graph without acquiring providers or opening a listener.
Configuration factories must be dependency-free for inspection; capture
explicit values in a zero-dependency factory when needed. It emits one proto3
file per protobuf package from the same registered methods the server uses.
The files are for clients and tooling and are not needed at server startup.

Message declarations support singular and repeated `bool`, `bytes`, `double`,
`fixed32`, `float`, `int32`, `sfixed32`, `sint32`, `string`, and `uint32` fields.
Use the protobuf field names in handlers. Missing request fields decode to
protobuf defaults (an empty array for repeated fields). Return all declared
response fields. Nested messages, enums, maps, presence and 64-bit fields
are not supported in this version.

The generated files describe the current server, not compatibility with older
clients. Keep published service and RPC names and field numbers stable. Never
reuse a removed field number; compare the exported files with the last published
contract in CI (for example with `buf breaking`).

## Middleware replacement

`GrpcMiddlewareId.payload` identifies the middleware attached by `@Payload`.
See [replacing middleware](../../README.md#replacing-middleware).
