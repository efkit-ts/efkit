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

Use [schema generation](/tooling/schema-generation/) with `--type graphql` to
export SDL. The
[GraphQL package guide](https://github.com/efkit-ts/efkit/tree/main/packages/graphql)
details supported schemas and resolver restrictions.
