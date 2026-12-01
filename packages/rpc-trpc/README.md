# @effex/rpc-trpc

The official tRPC server serves query/mutation and batch protocols through
`UseRpc({ adapter: trpcServer({ connection, port? }), handlers })`, or the shorthand
`UseTrpc({ connection, port?, basePath?, handlers })`. Declare handlers with
`TrpcProcedure({ name, type: "query" | "mutation", input, output })`; input and
output are Effect schemas. The handler receives decoded `context.payload`.

`trpcServer({ connection, port?, basePath? }, token?)` (`connection` and `port` may instead be
`{ inject, useFactory }`; `basePath` stays static) returns an adapter definition (a `TrpcAdapter`
plus its OpenAPI description). It accepts a Node HTTP Server instance
or an owner-visible DI token. With `port`, Effex owns listening and closes the
server. Without `port`, an externally listening server stays open; Effex removes
only its listener and interrupts its active calls at release.

`RpcModule.getSchemas` exposes the schema-derived OpenAPI description without
listening. The tRPC wire protocol, not plain REST, remains the callable contract.
No documentation UI is mounted. Modules that select the same adapter token share one server (see
[`@effex/rpc`](../rpc/README.md)).

See [the runnable protocol example](../../apps/example-protocols/README.md).

Run the official-client live protocol proof:

```sh
pnpm exec vitest run packages/rpc-trpc/test
```
