# @efkit/rpc-trpc

[![npm](https://img.shields.io/npm/v/@efkit/rpc-trpc/alpha)](https://www.npmjs.com/package/@efkit/rpc-trpc)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/rpc/rpc-trpc)

The official tRPC server serves query/mutation and batch protocols through
`UseRpc({ adapter: trpcServer(options), handlers })`, or the shorthand
`UseTrpc({ handlers }, options)`, where `options` is `{ basePath? }` or a
generator that reads what it needs and returns it. Each served handler requires
`Procedure(name, "query" | "mutation")` and `@Payload` and `@Response` from
`@efkit/schema/trpc`, which declare its Effect schemas. The handler receives the
decoded `context.payload`, and the adapter encodes its result with the response
schema.

`trpcServer(options?, token?)` returns an adapter definition for a `TrpcAdapter`.
It registers HTTP handlers on the shared `HttpModule`; the host must provide an
Effect `HttpServer` layer, such as NodeHttpServer or `@efkit/http-uws`. A `basePath`
given as a value, or returned by a generator that reads nothing, mounts the exact
route at declaration; a generator that reads a provider mounts every route and
the adapter answers 404 outside the base path it reads at bootstrap.

[`@efkit/schema-cli`](../../extensions/schema-cli/README.md) emits the schema-derived OpenAPI description without
listening. A base path read from a provider at bootstrap is not part of that
description. The tRPC wire protocol, not plain REST, remains the callable contract.
Modules that select the same adapter token share one server (see
[`@efkit/rpc`](../rpc/README.md)).

See [the runnable protocol example](../../../examples/example-protocols/README.md).

Run the official-client live protocol proof:

```sh
pnpm exec vitest run packages/rpc/rpc-trpc/test
```
