# @efkit/graphql

[![npm](https://img.shields.io/npm/v/@efkit/graphql/alpha)](https://www.npmjs.com/package/@efkit/graphql)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/graphql/graphql)

Register GraphQL operations through `UseGraphql({ adapter, handlers })`. It
uses the existing RPC lifecycle and EventModule dispatch. Effect schemas can
define the GraphQL wire types and validate the handler's payload and result.

```ts
import type { GraphqlContext } from "@efkit/graphql";
import { Module } from "@efkit/core";
import { Payload, Query, UseGraphql } from "@efkit/graphql";
import { yoga } from "@efkit/graphql-yoga";
import { Schema } from "effect";

const Input = Schema.Struct({ name: Schema.String }).annotate({ identifier: "GetUser" });
const User = Schema.Struct({ name: Schema.String }).annotate({ identifier: "User" });

@Query(User)
@Payload(Input)
class GetUserResolver {
  handle(context: GraphqlContext<typeof Input.Type>) {
    return { name: context.payload.name };
  }
}

@Module()
@UseGraphql({ adapter: yoga({}), handlers: [GetUserResolver] })
class AppModule {}
```

`GetUserResolver` defaults to the `GetUser` GraphQL field; `Handler`,
`Processor` and `Controller` suffixes are also stripped. Use
`@Query(User, { name: "lookupUser" })` to override the field name, especially
when class names may be minified. `@Payload` declares a single `input`
argument. Guards run before payload decoding; result middleware runs before
response encoding. A `Schema.Class` result must be a class instance.

The compiler uses each schema's encoded side. It supports structs/classes,
strings, booleans, numbers, arrays, optional keys and nullable values, including
named recursive objects. GraphQL `Float` represents finite numbers only.
Tuples, maps, arbitrary unions, literal enums, symbol fields, bigints and
custom scalar shapes fail explicitly. Effect validation remains authoritative
for refinements GraphQL cannot express.

`schema:generate --type graphql` writes SDL without starting the application.
`efkit type:generate --type graphql --schema schema.graphql` generates schema
types through GraphQL Code Generator; it does not generate operation types.

## Subscriptions with Yoga

Register `@Subscription(Output, { name? })` alongside a query in `UseGraphql`
with `yoga({})`. Apollo supports queries and mutations only and rejects
subscription declarations and schemas at startup.

```ts
import type { GraphqlContext } from "@efkit/graphql";
import { Payload, Subscription } from "@efkit/graphql";
import { Schema, Stream } from "effect";

const TickInput = Schema.Struct({ start: Schema.Number }).annotate({ identifier: "TickInput" });
const Tick = Schema.Struct({ count: Schema.FiniteFromString }).annotate({ identifier: "Tick" });

@Subscription(Tick, { name: "ticks" })
@Payload(TickInput)
class TickSubscription {
  handle({ payload }: GraphqlContext<typeof TickInput.Type>) {
    return Stream.make({ count: payload.start }, { count: payload.start + 1 });
  }
}
```

Send a JSON `POST` to the GraphQL endpoint (`/graphql` by default), with
`Content-Type: application/json`, `Accept: text/event-stream`, and a body such as
`{"query":"subscription { updates: ticks(input: {start: 41}) { count } }"}`.
Yoga applies the selection set to each encoded item. The `next` events contain
`{"data":{"updates":{"count":"41"}}}` and then `"42"` in the same shape, followed
by `complete`. SSE comment lines are keepalives, not GraphQL results.

The RPC guard runs once, before payload decoding and source creation. The
handler (sync, Promise, Effect, or Efkit generator) must return an Effect
`Stream` of decoded `Output.Type` items, not a single item. Result middleware
runs once on the stream; Efkit encodes each item lazily before GraphQL projects
it. A producer or encoder failure ends the stream and is reported to the owning
module; Yoga masks the error on the wire.

Resolve services when opening the stream through normal handler DI. The opener
scope closes before the first pull, so do not capture its event store,
request-scoped providers, or transactions in the producer. Acquire long-lived
producer resources in the stream scope, which closes on completion, failure,
disconnect, or shutdown. Keep database work in short units: close any
transaction before yielding an item or waiting for the next event.

## Prebuilt schemas

Alternatively, pass an existing `GraphQLSchema`:

```ts
import { Module } from "@efkit/core";
import { GraphqlOperation, UseGraphql } from "@efkit/graphql";
import { yoga } from "@efkit/graphql-yoga";
import { GraphQLObjectType, GraphQLSchema, GraphQLString } from "graphql";

const schema = new GraphQLSchema({
  query: new GraphQLObjectType({
    name: "Query",
    fields: { hello: { type: GraphQLString } },
  }),
});

@GraphqlOperation({ kind: "query", name: "hello" })
class HelloHandler {
  handle() {
    return "Hello";
  }
}

@Module()
@UseGraphql({ adapter: yoga({ schema }), handlers: [HelloHandler] })
class AppModule {}
```

For query/mutation schemas, swap `yoga` for `apollo` from
`@efkit/graphql-apollo` without changing the schema or handlers.
The host supplies an Effect `HttpServer` layer, shared with HTTP
and other HTTP-based RPC adapters. A handler's `GraphqlContext<Args>.payload` contains the
GraphQL-coerced arguments. Middleware and error handlers are the same as
`UseRpc`, and run within `RpcLifecycle`.

The adapter accepts a prebuilt `GraphQLSchema`, including one built externally
with TypeGraphQL. Efkit itself does not load TypeGraphQL's legacy decorators or
reflection metadata. TypeGraphQL schema construction is not yet integrated into
Efkit's standard decorator metadata or schema CLI.
If an important external schema builder requires `reflect-metadata`, its host
must initialize that dependency; Efkit itself does not load or depend on it.

**Schema resolvers are not executed.** If the supplied schema contains root
resolver functions, the adapter rejects it unless `replaceResolvers: true` is
explicitly supplied. That option replaces them with Efkit handlers; move any
TypeGraphQL authorization, validation and middleware to Efkit before enabling
it. This also applies to a supplied Yoga subscription field's `subscribe`
and `resolve` hooks: both are replaced. Non-root field resolvers are rejected.
For TypeGraphQL
object types, use data-only fields and `simpleResolvers: true` when building the
external schema.

Each root field needs exactly one matching operation handler. Missing,
duplicate, or undeclared operations fail startup before requests are admitted. Schema
generation is provided separately by
[`@efkit/schema-cli`](../../extensions/schema-cli/README.md).
With a supplied Yoga schema, a low-level `@GraphqlOperation({ kind: "subscription", name })`
also needs GraphQL `@Response(Output)` to encode individual stream items.
