# @efkit/client-grpc

[![npm](https://img.shields.io/npm/v/@efkit/client-grpc/alpha)](https://www.npmjs.com/package/@efkit/client-grpc)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/client-grpc)

An outbound unary gRPC client for [`@efkit/client`](../client/README.md), over `@grpc/grpc-js`.
A client app installs this package, `@efkit/client`,
`@grpc/grpc-js` and the generated code only.

```ts
import type { ProtoGrpcType } from "./generated/greeter.js";
// Generate the types once: proto-loader-gen-types --grpcLib=@grpc/grpc-js --outDir=src/generated greeter.proto
import type { GreeterClient } from "./generated/greeter/v1/Greeter.js";

const proto = loadPackageDefinition(loadSync("greeter.proto")) as unknown as ProtoGrpcType;

const GreeterEffects = createToken<GrpcClient<GreeterClient>>("greeter");

@UseClient({
  token: GreeterEffects,
  client: grpcClient({
    client: proto.greeter.v1.Greeter, // the generated class
    address: "greeter:50051",
    credentials: credentials.createSsl(),
    timeout: "5 seconds",
  }),
})
class OrdersFeature {}

// in a service that injects GreeterEffects
greeter.SayHello({ name: "Ada" }, { metadata: { "x-request-id": id } });
```

## Types come from the generated code

`grpcClient` takes the generated client
class, and `GrpcClient<GreeterClient>` is inferred from the generated `GreeterClient` interface:
one function per **unary** method, whose parameter is the generated request type and whose result is
`Effect<Reply, ServiceError>` with the generated reply type. Streaming methods are left out, so
calling one does not compile. A misspelled field, an undeclared method or a wrong reply type does not
compile either, and when the `.proto` changes and the code is regenerated, the call sites follow.
Methods keep the names the generator gives them (`proto-loader-gen-types` emits both `SayHello` and
`sayHello`).

It is tested against `proto-loader-gen-types` output (`@grpc/proto-loader`), whose loaded class carries
`service`. Any generator that emits a grpc-js client class with callback-style unary methods should
infer the same way (`ts-proto` with `outputServices=grpc-js`, `grpc_tools_node_protoc_ts`), but those
are untested here. When the class does not carry its service definition, pass it as `service`.

`grpcClient({ client, service?, address, credentials, channelOptions?, timeout? })` returns a client
definition. `service` is only needed when the class does not carry it, and the client throws a
`TypeError` that says so when neither is available. Each method takes
`(message, { metadata?, timeout? })` and fails with grpc-js's `ServiceError`, whose `code` is the gRPC
status. `credentials` is required, so plaintext is an explicit `credentials.createInsecure()`.

## Lifecycle and abort control

With `UseClient({ middleware })` each call runs the client lifecycle,
`auth -> envelope -> call -> result`, the same stage names as `@efkit/client-fetch`. Middleware rewrites
`context.request` (`method`, `message`, `metadata`, `timeout`) before the call and `context.result`
(the decoded reply) after it; type the hook's context as `GrpcCallContext`. A bearer token, for example, is `metadata: { authorization }` set in the
`auth` stage.

Interrupting the Effect cancels the call, `timeout` fails it with `DEADLINE_EXCEEDED`, and closing the
client's scope closes the channel and fails the calls still in flight.

Only unary calls are supported; streaming is not.
