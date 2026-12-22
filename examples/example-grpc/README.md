# Unary gRPC greeter

The [handler](./src/modules/greeter/presentation/handlers/say-hello.handlers.ts)
declares the RPC and its protobuf request and reply with `@Unary`, `@Payload`, and
`@Response`, and documents it with `@Operation`. It reads the decoded message from `context.payload.data` and
returns a reply. [main.ts](./src/main.ts) reads `GRPC_PORT` with `Config`, composes
[AppModule](./src/app.ts) from the decoded port and starts it.
[cli.ts](./src/cli.ts) registers the schema command with
[`@efkit/schema-cli`](../../packages/extensions/schema-cli/README.md). It builds the same root
from the same [description](./src/config/grpc.ts) and writes `.proto` files without
starting the server.

From the repository root, build and start the server:

```sh
pnpm example:grpc
```

To run the same built server on Bun:

```sh
pnpm example:grpc:bun
```

The Bun command uses the example's tsconfig while resolving workspace packages, keeping shared
Efkit module metadata on the built package entrypoints.

Once the example has been built, generate the client contract and call the method with
[grpcurl](https://github.com/fullstorydev/grpcurl):

```sh
pnpm --filter @efkit/example-grpc schema
grpcurl -plaintext \
  -import-path examples/example-grpc/schemas/all -proto greeter.v1.proto \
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
Set `GRPC_PORT` to change the default port 50051. `0` selects an ephemeral port; any
other value outside `0..65535` fails before the server is created.

The feature uses `UseGrpc({ handlers }, { address, credentials })`, the shorthand for
`UseRpc({ adapter: grpcServer({ address, credentials }), handlers })`. The adapter
owns the listener; modules that select the same adapter share one listener.
