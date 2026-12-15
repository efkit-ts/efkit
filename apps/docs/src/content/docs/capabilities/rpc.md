---
title: gRPC, tRPC and JSON-RPC
description: Declare code-first RPC handlers and choose a transport.
---

`@efkit/rpc` supplies shared RPC registration and lifecycle machinery.
Register handlers with an adapter, then provide the transport resources that
adapter requires.

## Supported server adapters

- **Unary and client-streaming gRPC:** `grpcServer` from [`@efkit/rpc-grpc`](/api/rpc-grpc/), or
  its `UseGrpc` shorthand.
- **tRPC:** `trpcServer` from [`@efkit/rpc-trpc`](/api/rpc-trpc/), or its
  `UseTrpc` shorthand.
- **JSON-RPC 2.0:** `jsonRpcServer` from [`@efkit/rpc-jsonrpc`](/api/rpc-jsonrpc/),
  or its `UseJsonRpc` shorthand.
- **GraphQL:** the [`@efkit/graphql`](/capabilities/graphql/) adapters compose
  `RpcAdapter` too.

## A custom adapter

An `RpcAdapter` is any object with one method:

```ts
import type { RpcAdapter } from "@efkit/rpc";

interface RpcAdapter {
  serve(context: RpcServeContext): Effect.Effect<Effect.Effect<void>, Scope.Scope>;
}
```

`serve` receives the bus, the handlers' declarations, the registrations that
selected the adapter, and a readiness gate; it returns the effect that runs
the listener. Register your implementation with `UseRpc`:

```ts
import { Module } from "@efkit/core";
import { UseRpc } from "@efkit/rpc";

class UdpAdapter {
  serve(context: RpcServeContext) {
    return Effect.acquireRelease(
      Effect.sync(() => listen(context)),
      (server) => Effect.promise(() => server.close()),
    );
  }
}

@Module()
@UseRpc({ adapter: UdpAdapter, handlers: [SayHelloHandler] })
class UdpRpcModule {}
```

See [Write your extension](/extensions/write-your-extension/) for how a
module resolves an adapter.

## gRPC

The gRPC adapter is **code-first** and uses `@grpc/grpc-js`. Define messages in
TypeScript and declare each method with `@Unary` or `@Stream`,
`@Payload`, and `@Response`. The adapter owns its listener and closes it
with the application. If you supply a native server, its listener lifetime
transfers to the adapter.

Define the protobuf messages and handler, then register it with `UseGrpc`:

```ts
import { Module } from "@efkit/core";
import { Unary, UseGrpc, defineMessage, type GrpcEventContext } from "@efkit/rpc-grpc";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/grpc";
import { ServerCredentials } from "@grpc/grpc-js";

const HelloRequest = defineMessage({
  name: "HelloRequest",
  fields: { name: { number: 1, type: "string" } },
});
const HelloReply = defineMessage({
  name: "HelloReply",
  fields: { greeting: { number: 1, type: "string" } },
});

@Unary({ service: "greeter.v1.Greeter", rpc: "SayHello" })
@Operation({ summary: "Return a greeting." })
@Payload(HelloRequest)
@Response(HelloReply)
class SayHelloHandler {
  handle(context: GrpcEventContext<typeof HelloRequest>) {
    return { greeting: `Hello, ${context.payload.data.name}!` };
  }
}

@Module()
@UseGrpc(
  { handlers: [SayHelloHandler] },
  { address: "127.0.0.1:50051", credentials: ServerCredentials.createInsecure() },
)
class GreeterModule {}
```

Document an RPC with `@Operation` from `@efkit/schema`: the exported proto
comments the RPC with the operation's `summary`, then its `description`.

The [gRPC greeter](https://github.com/efkit-ts/efkit/tree/main/examples/example-grpc)
shows the complete host and generates a `.proto` document for a client.

### Client-streaming requests

Declare a streaming request with `@Stream` and `stream: true`. `@Payload`
describes each protobuf message; `context.payload.data` emits them as an
Effect stream. The handler returns one response.

```ts
import { Stream, defineMessage, type GrpcStreamContext } from "@efkit/rpc-grpc";
import { Payload, Response } from "@efkit/schema/grpc";
import { Effect, Stream as EffectStream } from "effect";

const Chunk = defineMessage({
  name: "Chunk",
  fields: { data: { number: 1, type: "bytes" } },
});
const Result = defineMessage({
  name: "Result",
  fields: { size: { number: 1, type: "uint32" } },
});

@Stream({ service: "files.v1.Files", rpc: "Upload", stream: true })
@Payload(Chunk)
@Response(Result)
class Upload {
  handle(context: GrpcStreamContext<typeof Chunk>) {
    return EffectStream.runFold(
      context.payload.data,
      () => 0,
      (size, chunk) => size + chunk.data.length,
    ).pipe(Effect.map((size) => ({ size })));
  }
}
```

Register `Upload` in `UseGrpc` as with a unary handler. The generated proto
marks the request as `stream`; cancellation interrupts the handler. For file
storage, pipe the chunks to `LocalFileStorage.save` from
[`@efkit/storage`](/api/storage/) within an Effect scope.

## tRPC

`@efkit/rpc-trpc` serves queries and mutations through the official tRPC
server. Register `Procedure` handlers with `UseTrpc`. The host supplies
an Effect HTTP server; the adapter mounts routes on it.

```ts
import type { EventContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { Procedure, UseTrpc } from "@efkit/rpc-trpc";
import { Payload, Response } from "@efkit/schema/trpc";
import { Schema } from "effect";

const GreetingInput = Schema.Struct({ name: Schema.String });

@Procedure("hello", "query")
@Payload(GreetingInput)
@Response(Schema.String)
class Hello {
  handle(context: EventContext<unknown, typeof GreetingInput.Type>) {
    return `Hello, ${context.payload!.name}!`;
  }
}

@Module()
@UseTrpc({ handlers: [Hello] })
class GreeterModule {}
```

`Procedure(name, "query" | "mutation")` declares the procedure. `@Payload` and
`@Response` from `@efkit/schema/trpc` declare its Effect schemas, as they do for
a gRPC method. The tRPC adapter decodes the input before the handler and encodes
the result afterward.

The [protocols example](https://github.com/efkit-ts/efkit/tree/main/examples/example-protocols)
contains a runnable host. A `basePath` read from an injected provider is
resolved at startup and omitted from the generated OpenAPI description.

## JSON-RPC

`@efkit/rpc-jsonrpc` serves [JSON-RPC 2.0](https://www.jsonrpc.org/specification)
through the host's Effect HTTP server. Register methods with `UseJsonRpc`;
`JsonRpcMethod(name)` declares each method, and `@Payload` and `@Response` from
`@efkit/schema/jsonrpc` declare its Effect schemas.

```ts
import type { EventContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { JsonRpcMethod, UseJsonRpc } from "@efkit/rpc-jsonrpc";
import { Payload, Response } from "@efkit/schema/jsonrpc";
import { Schema } from "effect";

const GreetingInput = Schema.Struct({ name: Schema.String });

@JsonRpcMethod("hello")
@Payload(GreetingInput)
@Response(Schema.Struct({ greeting: Schema.String }))
class Hello {
  handle(context: EventContext<unknown, typeof GreetingInput.Type>) {
    return { greeting: `Hello, ${context.payload!.name}!` };
  }
}

@Module()
@UseJsonRpc({ handlers: [Hello] }, { path: "/jsonrpc" })
class GreeterModule {}
```

`@Payload` takes a struct for by-name params or a tuple for by-position params.
The endpoint answers `POST` with a single request or a batch, and a notification
runs without a response. A failure answers a fixed JSON-RPC error and is
reported to the module's error handlers.

The same declarations produce an [OpenRPC](https://www.open-rpc.org/docs)
document: the method `rpc.discover` answers it at runtime, and
`@efkit/schema-cli` writes it with
[`--type openrpc`](/extensions/schema-generation/). The protocols example
serves the `hello` method above; its document is the
[JSON-RPC OpenRPC description](/artifacts/jsonrpc/).

See [GraphQL](/capabilities/graphql/) for GraphQL operations and adapters.
