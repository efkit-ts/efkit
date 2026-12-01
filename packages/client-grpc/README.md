# @effex/client-grpc

An outbound unary gRPC client for [`@effex/client`](../client/README.md), over `@grpc/grpc-js`.
It does not depend on `@effex/rpc-grpc`: a client app installs this package, `@effex/client` and
`@grpc/grpc-js` only.

```ts
const Greeter = grpcService("greeter.v1.Greeter", {
  SayHello: {
    encode: (message: HelloRequest) => HelloRequest.encode(message).finish(), // protobufjs, generated code, or your own
    decode: (bytes) => HelloReply.decode(bytes),
  },
});

const GreeterClient = createToken<GrpcClient<typeof Greeter>>("greeter");

@UseClient({
  token: GreeterClient,
  client: grpcClient({
    service: Greeter,
    address: "greeter:50051",
    credentials: credentials.createSsl(),
    timeout: "5 seconds",
  }),
})
class OrdersFeature {}

// in a service that injects GreeterClient
greeter.SayHello({ name: "Ada" }, { metadata: { "x-request-id": id } });
```

## Strictly typed

`grpcService(name, methods)` declares a service once, and everything is inferred from it. The client
is `GrpcClient<typeof Greeter>`: one function per declared method, whose parameter is that method's
request type (from its `encode`) and whose result is `Effect<Reply, ServiceError>` (from its `decode`).
A misspelled field, a method the service does not declare, or a wrong reply type does not compile. The
call path `/greeter.v1.Greeter/SayHello` is derived from the service and method names, never written
by hand. The token should be typed `GrpcClient<typeof Greeter>` so injection stays typed too.

`grpcClient({ service, address, credentials, channelOptions?, timeout? })` returns a client definition.
Each method takes `(message, { metadata?, timeout? })` and fails with grpc-js's `ServiceError`, whose
`code` is the gRPC status. `credentials` is required, so plaintext is an explicit
`credentials.createInsecure()`.

## Lifecycle and abort control

With `UseClient({ middleware })` each call runs the client lifecycle,
`auth -> envelope -> call -> result`, the same stage names as `@effex/client-fetch`. Middleware rewrites
`context.request` (`service`, `method`, `message`, `metadata`, `timeout`) before the call and `context.result`
(the decoded reply) after it; type the hook's context as `GrpcCallContext`. A bearer token, for example, is `metadata: { authorization }` set in the
`auth` stage.

Interrupting the Effect cancels the call, `timeout` fails it with `DEADLINE_EXCEEDED`, and closing the
client's scope closes the channel and fails the calls still in flight.

Only unary calls are supported; streaming is not.
