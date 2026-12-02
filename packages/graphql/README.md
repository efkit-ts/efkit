# @effex/graphql

Register GraphQL operations through `UseGraphql({ adapter, handlers })`. It
uses the existing RPC lifecycle and EventModule dispatch. Effect schemas can
define the GraphQL wire types and validate the handler's payload and result.

```ts
import type { GraphqlContext } from "@effex/graphql";
import { Module } from "@effex/core";
import { Payload, Query, UseGraphql } from "@effex/graphql";
import { yoga } from "@effex/graphql-yoga";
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
`effex type:generate --type graphql --schema schema.graphql` generates schema
types through GraphQL Code Generator; it does not generate operation types.

## Prebuilt schemas

Alternatively, pass an existing `GraphQLSchema`:

```ts
import { Module } from "@effex/core";
import { GraphqlOperation, UseGraphql } from "@effex/graphql";
import { yoga } from "@effex/graphql-yoga";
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

Swap `yoga` for `apollo` from `@effex/graphql-apollo`; the schema and handlers
do not change. The host supplies an Effect `HttpServer` layer, shared with HTTP
and other HTTP-based RPC adapters. A handler's `GraphqlContext<Args>.payload` contains the
GraphQL-coerced arguments. Middleware and error handlers are the same as
`UseRpc`, and run within `RpcLifecycle`.

The adapter accepts a prebuilt `GraphQLSchema`, including one built externally
with TypeGraphQL. Effex itself does not load TypeGraphQL's legacy decorators or
reflection metadata. TypeGraphQL schema construction is not yet integrated into
Effex's standard decorator metadata or schema CLI.
If an important external schema builder requires `reflect-metadata`, its host
must initialize that dependency; Effex itself does not load or depend on it.

**Schema resolvers are not executed.** If the supplied schema contains root
resolver functions, the adapter rejects it unless `replaceResolvers: true` is
explicitly supplied. That option replaces them with Effex handlers; move any
TypeGraphQL authorization, validation and middleware to Effex before enabling
it. Non-root field resolvers and subscriptions are rejected. For TypeGraphQL
object types, use data-only fields and `simpleResolvers: true` when building the
external schema.

Each root field needs exactly one matching operation handler. Missing,
duplicate, or undeclared operations fail startup before requests are admitted. Schema
generation is provided separately by
[`@effex/schema-cli`](../schema-cli/README.md).
