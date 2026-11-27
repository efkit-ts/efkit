# Unary gRPC greeter

The [handler](./src/modules/greeter/presentation/handlers/say-hello.handlers.ts)
declares the RPC and its protobuf request and reply with `@Unary`, `@Payload`, and
`@Response`. It reads the decoded message from `context.payload.data` and
returns a reply. [main.ts](./src/main.ts) starts [AppModule](./src/app.ts).
[cli.ts](./src/cli.ts) registers the `proto` command with
[`@effex/cli`](../../packages/cli/README.md). It inspects the same `AppModule`
and writes its `.proto` files to `dist/` without starting the server.

From the repository root, build and start the server:

```sh
pnpm example:grpc
```

Once the example has been built, generate the client contract and call the method with
[grpcurl](https://github.com/fullstorydev/grpcurl):

```sh
pnpm --filter @effex/example-grpc proto
grpcurl -plaintext \
  -import-path apps/example-grpc/dist -proto greeter.v1.proto \
  -d '{"name":"Ada"}' \
  127.0.0.1:50051 greeter.v1.Greeter/SayHello
```

```json
{
  "greeting": "Hello, Ada!"
}
```

The example listens only on loopback and uses plaintext credentials for local
development. Stop it with Ctrl+C.
Set `GRPC_PORT` to change the default port 50051.

The feature uses `UseRpc({ namespace: "greeter", server: grpcServer(), handlers })`
from `@effex/rpc` and `@effex/rpc-grpc`. `UseGrpc({ handlers })` remains the equivalent
shorthand; its live tests use the same protobuf planner and listener. The host
supplies `GrpcServer.layer`. This is a server resource, not a `grpc.Client` channel.
