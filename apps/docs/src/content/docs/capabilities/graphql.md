---
title: GraphQL
description: Declare code-first GraphQL operations and select an adapter.
---

Efkit supports **code-first GraphQL**: declare operations with decorators and
Effect schemas, then generate the GraphQL schema from those declarations.
`UseGraphql` mounts on the host's Effect HTTP server.

```ts
import { Module } from "@efkit/core";
import { Payload, Query, UseGraphql, type GraphqlContext } from "@efkit/graphql";
import { yoga } from "@efkit/graphql-yoga";
import { Schema } from "effect";

const Input = Schema.Struct({ name: Schema.String }).annotate({ identifier: "GreetingInput" });
const Greeting = Schema.Struct({ message: Schema.String }).annotate({ identifier: "Greeting" });

@Query(Greeting, { name: "hello" })
@Payload(Input)
class Hello {
  handle(context: GraphqlContext<typeof Input.Type>) {
    return { message: `Hello, ${context.payload.name}!` };
  }
}

@Module()
@UseGraphql({ adapter: yoga({}), handlers: [Hello] })
class GraphqlModule {}
```

The resulting `hello` field accepts an `input` argument. Choose `yoga` from
[`@efkit/graphql-yoga`](/api/graphql-yoga/) or `apollo` from
[`@efkit/graphql-apollo`](/api/graphql-apollo/). An existing `GraphQLSchema`
can also be passed to either adapter.

A custom GraphQL transport implements the same `RpcAdapter` contract that
gRPC and tRPC use; see [A custom adapter](/capabilities/rpc/#a-custom-adapter)
on the gRPC and tRPC page. `UseGraphql` composes `UseRpc`, so the
registration shape is the same.

## Stream results with Yoga

Use `@Subscription` from `@efkit/graphql` with the Yoga adapter. Add the
subscription handler to the `handlers` list alongside `Hello`:

```ts
import { Payload, Subscription, type GraphqlContext } from "@efkit/graphql";
import { Schema, Stream } from "effect";

const TickInput = Schema.Struct({ start: Schema.Number }).annotate({ identifier: "TickInput" });
const Tick = Schema.Struct({ count: Schema.FiniteFromString }).annotate({ identifier: "Tick" });

@Subscription(Tick, { name: "ticks" })
@Payload(TickInput)
class Ticks {
  handle({ payload }: GraphqlContext<typeof TickInput.Type>) {
    return Stream.make({ count: payload.start }, { count: payload.start + 1 });
  }
}
```

```sh
curl -N http://localhost:3000/graphql \
  -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  --data '{"query":"subscription { updates: ticks(input: {start: 41}) { count } }"}'
```

An SSE `next` event carries `{"data":{"updates":{"count":"41"}}}`. The next
result has `"42"`, followed by `complete`. `count` is a number in the stream
and a string on the wire because Efkit encodes each item with the response
schema before Yoga runs the selection set. Apollo is a query/mutation adapter;
it rejects subscriptions at startup.

The RPC guard runs before input validation and opening the source, once per
operation. The opener's scope closes before the first pull. Acquire producer
resources in the stream scope, which is released on completion, failure,
disconnect, or shutdown. Don't carry opener-scoped providers or the event store
into the stream; finish each transaction before emitting or waiting.

## Export SDL

Use the [schema generation extension](/extensions/schema-generation/) with `--type graphql` to
export SDL. The
[GraphQL package guide](https://github.com/efkit-ts/efkit/tree/main/packages/graphql/graphql)
details supported schemas and resolver restrictions.
