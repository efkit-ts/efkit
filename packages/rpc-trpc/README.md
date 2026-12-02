# @effex/rpc-trpc

The official tRPC server serves query/mutation and batch protocols through
`UseRpc({ adapter: trpcServer({ basePath? }), handlers })`, or the shorthand
`UseTrpc({ basePath?, handlers })`. Declare handlers with
`TrpcProcedure({ name, type: "query" | "mutation", input, output })`; input and
output are Effect schemas. The handler receives decoded `context.payload`.

`trpcServer({ basePath? }, token?)` returns an adapter definition for a `TrpcAdapter`.
It registers HTTP handlers on the shared `HttpModule`; the host must provide an
Effect `HttpServer` layer, such as NodeHttpServer or `@effex/http-uws`. The adapter
does not create or listen on a separate server.

[`@effex/schema-cli`](../schema-cli/README.md) emits the schema-derived OpenAPI description without
listening. The tRPC wire protocol, not plain REST, remains the callable contract.
No documentation UI is mounted. Modules that select the same adapter token share one server (see
[`@effex/rpc`](../rpc/README.md)).

See [the runnable protocol example](../../apps/example-protocols/README.md).

Run the official-client live protocol proof:

```sh
pnpm exec vitest run packages/rpc-trpc/test
```
