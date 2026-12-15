# @efkit/rpc-jsonrpc

[![npm](https://img.shields.io/npm/v/@efkit/rpc-jsonrpc/alpha)](https://www.npmjs.com/package/@efkit/rpc-jsonrpc)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/rpc/rpc-jsonrpc)

Serves [JSON-RPC 2.0](https://www.jsonrpc.org/specification) through
`UseRpc({ adapter: jsonRpcServer(options), handlers })`, or the shorthand
`UseJsonRpc({ handlers }, options)`, where `options` is `{ path? }` or a
generator that reads what it needs and returns it. Each served handler requires
`JsonRpcMethod(name)` and `@Payload` and `@Response` from
`@efkit/schema/jsonrpc`, which declare its Effect schemas. `@Payload` takes a
struct for by-name params or a tuple for by-position params, and a request
without `params` decodes as `{}`. The handler receives the decoded
`context.payload`, and the adapter encodes its result with the response schema;
a handler that returns `undefined` answers `result: null`.

```ts
import type { EventContext } from "@efkit/events";
import { Module } from "@efkit/core";
import { JsonRpcMethod, UseJsonRpc } from "@efkit/rpc-jsonrpc";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/jsonrpc";
import { Schema } from "effect";

const User = Schema.Struct({ id: Schema.String, name: Schema.String });

@JsonRpcMethod("user.get")
@Operation({ summary: "Get a user" })
@Payload(Schema.Struct({ id: Schema.String }))
@Response(User)
class GetUser {
  handle(context: EventContext<unknown, { id: string }>) {
    return { id: context.payload!.id, name: "Ada" };
  }
}

@Module()
@UseJsonRpc({ handlers: [GetUser] }, { path: "/rpc" })
class UsersModule {}
```

`jsonRpcServer(options?, token?)` returns an adapter definition for a
`JsonRpcAdapter`. It registers HTTP handlers on the shared `HttpModule`; the host
must provide an Effect `HttpServer` layer, such as NodeHttpServer or
`@efkit/http-uws`. The endpoint answers `POST` with `200`, answers 405 to any
other method and takes a single request or a batch. A `path` given as a value,
or returned by a generator that reads nothing, mounts the exact route at
declaration; a generator that reads a provider mounts every route and the
adapter answers 404 outside the path it reads at bootstrap. Method names are
unique across the adapter's registrations and may not start with the `rpc.`
prefix JSON-RPC reserves.

Each call dispatches through `RpcLifecycle`: `params` decode with the payload
schema before the handler, and the result is encoded with the response schema
after it. A notification, a request without `id`, runs its handler and gets no
response; a body of only notifications answers `204`. Aborting the HTTP request,
or closing the adapter, interrupts the calls it runs.

A failure is reported to the registration's error handlers with source
`jsonrpc` and step `rpc.request`, and answers an error that carries none of the
failure: `-32602 Invalid params` when `params` do not decode with the payload
schema, `-32603 Internal error` for any other failure. The error object repeats
its code and message in `data`, as Effect's serializer writes it. A method no
handler declares answers `-32601 Method not found`, a body that is not JSON
`-32700 Parse error` and an item that is not a request `-32600 Invalid Request`
with a null `id`. Two details follow the serializer: a request whose `id` is
`null` is answered with an empty-string `id`, and the `jsonrpc` member is not
checked.

`rpc.discover` answers the [OpenRPC](https://www.open-rpc.org/docs) document of
the declared methods: one method per handler, with its `summary` and
`description` taken from `@Operation` and a server at the endpoint.
[`@efkit/schema-cli`](../../extensions/schema-cli/README.md) writes the same
document without listening; a path read from a provider at bootstrap is not part
of that document. Modules that select the same adapter token share one server
(see [`@efkit/rpc`](../rpc/README.md)).

See [the runnable protocol example](../../../examples/example-protocols/README.md).

Run the OpenRPC client live protocol proof:

```sh
pnpm test:integration packages/rpc/rpc-jsonrpc/test
```
