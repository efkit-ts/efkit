# @efkit/rpc-grpc

[![npm](https://img.shields.io/npm/v/@efkit/rpc-grpc/alpha)](https://www.npmjs.com/package/@efkit/rpc-grpc)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/rpc/rpc-grpc)

Code-first gRPC for Node.js, using the same event machinery as
[`@efkit/http`](../../http/http/README.md). Each RPC uses one Efkit lifecycle after
`grpc-js` selects the method. Add `@efkit/rpc-grpc` and `@grpc/grpc-js` to the
application. Each served handler requires `@Unary` or `@Stream`, `@Payload` and
`@Response`.

See the [runnable gRPC greeter](../../../examples/example-grpc/README.md) for a complete
server, `.proto` export, and a `grpcurl` call.

```ts
import type { GrpcEventContext, GrpcEventHandler, GrpcMethod } from "@efkit/rpc-grpc";
import { Module } from "@efkit/core";
import { Unary, UseGrpc, defineMessage } from "@efkit/rpc-grpc";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/grpc";
import { ServerCredentials } from "@grpc/grpc-js";

const SayHello = {
  service: "greeter.v1.Greeter",
  rpc: "SayHello",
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
@Operation({ summary: "Return a greeting." })
@Payload(HelloRequest)
@Response(HelloReply)
class SayHelloHandler implements GrpcEventHandler<typeof HelloRequest, typeof HelloReply> {
  handle(context: GrpcEventContext<typeof HelloRequest>) {
    const { data } = context.payload;
    return { greeting: `Hello ${data.name}` };
  }
}

@Module()
@UseGrpc(
  {
    handlers: [SayHelloHandler],
  },
  {
    address: "127.0.0.1:50051",
    credentials: ServerCredentials.createInsecure(),
  },
)
export class AppModule {}
```

`UseGrpc` is the shorthand for `UseRpc({ adapter: grpcServer({ address, credentials }), handlers })`
from `@efkit/rpc`. `grpcServer(options, token?)` returns an adapter definition: a `GrpcAdapter`
provided under `token` (or a generated one). `UseRpc` registers the definition's provider on the declaring module.
The adapter owns the listener, which opens when the application starts
and closes with it (and is skipped with `createApplication(Root, { app: { cli: { enable: true } } })`).
`grpcServer` and `UseGrpc` also accept a generator that reads what it needs and
returns these options: `UseGrpc({ handlers }, function* () { ... })`.
`grpcServer({ connection })` can receive a native `grpc.Server` or a visible DI token for it.
Supplying a server transfers its listener lifetime to the adapter; Efkit shuts it down once,
including rollback. Do not also dispose it in a provider. A `grpc.Client` is a distinct outbound
channel and is not accepted here (see [`@efkit/client-grpc`](../../extensions/client-grpc/README.md)).

**One listener, several modules.** Modules that select the same adapter token are served by one
adapter on one listener, and each handler keeps its owner. Provide the adapter in a module they all
import, then select its token:

```ts
const server = grpcServer({ address, credentials });

@Module()
@UseRpc({ adapter: server, handlers: [] }) // provides the adapter, no handlers of its own
class Listener {}

@Module()
@UseModule(Listener)
@UseRpc({ adapter: server.token, handlers: [OrdersHandler] })
class Orders {}
```

The lifecycle is `RpcLifecycle` from `@efkit/rpc` and is not configurable. Hook its stages with
middleware, as everywhere else: `UseGrpc({middleware: [Audit]}, {...})`, or the `EventModule`
`middleware` option for a module or the whole app, with `@OnStage(RpcLifecycle, "guard")`.

`service` can include a protobuf package; `rpc` is the case-sensitive wire
name. `stream` defaults to `false`. Document an RPC
with [`@Operation`](../../schemas/schema/README.md#operation-and-response-metadata): the
exported proto comments the RPC with its `summary`, then its `description`.
The decorators check an explicitly typed handler's request context and response type in
TypeScript, so VS Code displays mismatches without generating client code.
Incomplete declarations and duplicate RPC paths fail during module composition.

`RpcLifecycle` runs `guard`, `validate`, the handler, then `result`.
Efkit decodes the wire request in `validate` with `ProtobufMessage.decode` and populates
`context.payload` with `{ metadata, data }`. `metadata` is gRPC call
metadata, not a protobuf field or Efkit's `context.metadata`. Handling may be
synchronous, asynchronous, or Effect-based. See
[Lifecycles](../../../docs/lifecycles.md) for middleware scoping.

## Client streaming

`@Stream` declares a client-streaming method: the client sends several
messages and receives one response. Its `GrpcMethod` declares `stream: true`.
`@Payload` types each message; `context.payload.data` is the lazy Effect stream
of decoded messages.

```ts
import type { GrpcStreamContext, GrpcStreamEventHandler } from "@efkit/rpc-grpc";
import { serviceKey } from "@efkit/core";
import { Stream, defineMessage } from "@efkit/rpc-grpc";
import { Payload, Response } from "@efkit/schema/grpc";
import { LocalFileStorage } from "@efkit/storage";
import { Effect, Stream as EffectStream } from "effect";

const UploadChunk = defineMessage({
  name: "UploadChunk",
  fields: { data: { number: 1, type: "bytes" } },
});
const UploadReply = defineMessage({
  name: "UploadReply",
  fields: { key: { number: 1, type: "string" } },
});

@Stream({ service: "files.v1.Uploader", rpc: "Upload", stream: true })
@Payload(UploadChunk)
@Response(UploadReply)
class Upload implements GrpcStreamEventHandler<typeof UploadChunk, typeof UploadReply> {
  *handle(context: GrpcStreamContext<typeof UploadChunk>) {
    const storage = yield* serviceKey(LocalFileStorage);
    const bytes = context.payload.data.pipe(EffectStream.map((chunk) => chunk.data));
    const key = yield* Effect.scoped(storage.save(bytes));
    return { key };
  }
}
```

The stream is pull-driven: the transport is paused while the handler is not
reading and resumed as it consumes. Messages are decoded one at a time, so a
malformed message fails the call with `INVALID_ARGUMENT` only when it is read.
A handler that returns before the request ends completes the call, and the
remaining request is released. Cancellation interrupts the handler and runs its
finalizers. The host supplies the services a handler reads, such as
`NodeServices.layer` for local file storage.
The local storage key is an internal filesystem path; do not expose it to
untrusted clients.

## Export the contract

```sh
node dist/cli.js schema:generate --type proto
```

Add [`UseSchemaCli`](../../extensions/schema-cli/README.md) to a separate CLI app first.
The command inspects the module graph without acquiring providers or opening a listener.
It emits one proto3
file per protobuf package from the same registered methods the server uses.
The files are for clients and tooling and are not needed at server startup.
Both come from `compilePlan(registrations, metadata)`, the public plan behind the
server: it groups the registered methods by package, emits the text, and resolves the
same declarations into `FileDescriptorProto`s with `ProtobufDescriptor.make` from
`effect/protobuf`. Each RPC's `output` is a `ProtobufDescriptor.MessageDescriptor`,
and a declaration that does not resolve fails the
whole plan with the affected service or message before a listener opens.

Message declarations support singular and repeated `bool`, `bytes`, `double`,
`fixed32`, `float`, `int32`, `sfixed32`, `sint32`, `string`, and `uint32` fields.
Use the protobuf field names in handlers. Missing request fields decode to
protobuf defaults (an empty array for repeated fields, an empty `Uint8Array` for
`bytes`); fields the message does not declare are dropped. Return all declared
response fields, each as its own non-null property: the server encodes replies with
`ProtobufMessage.encode` and answers `INTERNAL` for a missing or `null` field, a wrong
type, a non-array repeated field, a sparse array or an out-of-range integer. Nested
messages, enums, maps, presence and 64-bit fields are not supported in this version.

The generated files describe the current server, not compatibility with older
clients. Keep published service and RPC names and field numbers stable. Never
reuse a removed field number; compare the exported files with the last published
contract in CI (for example with `buf breaking`).

## Middleware replacement

`GrpcMiddlewareId.payload` identifies the middleware attached by `@Payload`.
See [replacing middleware](https://github.com/efkit-ts/efkit/blob/main/apps/docs/src/content/docs/fundamentals/events.md#replacing-middleware).
