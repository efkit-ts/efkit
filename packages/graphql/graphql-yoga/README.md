# @efkit/graphql-yoga

[![npm](https://img.shields.io/npm/v/@efkit/graphql-yoga/alpha)](https://www.npmjs.com/package/@efkit/graphql-yoga)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/graphql/graphql-yoga)

`yoga({ schema, path?, replaceResolvers? })` creates a Yoga RPC adapter definition
for [`UseGraphql`](../graphql/README.md). It registers HTTP handlers on the
shared `HttpModule`; provide an Effect `HttpServer` layer from the host.

`schema` is optional: omit it to compile handlers' Effect schema declarations.
The default path is `/graphql`.
GraphiQL and the landing page are disabled; the request body limit is 1 MiB.
Yoga is disposed on scope release and does not install process-exit handlers.

Before passing a schema with root resolvers, read the
[resolver replacement requirements](../graphql/README.md).

## GraphQL over SSE

Register a query and a [`@Subscription(Output)` handler](../graphql/README.md#subscriptions-with-yoga)
in `UseGraphql` with `yoga()`. Subscriptions use the same endpoint as queries
and mutations:

```sh
curl -N http://localhost:3000/graphql \
  -H 'Content-Type: application/json' \
  -H 'Accept: text/event-stream' \
  --data '{"query":"subscription { updates: ticks(input: {start: 41}) { count } }"}'
```

Yoga writes `next` events containing GraphQL results and `complete` when the
source ends. Efkit runs the RPC guard before decoding input or opening the
source. The handler returns an Effect `Stream` of decoded items; Efkit encodes
each item before Yoga executes the selection set.

The opener scope closes before the stream is pulled. Keep producer resources
in the stream scope and release transactions before emitting items or waiting
for more work. Request cancellation and adapter shutdown interrupt pending
pulls and release producer resources.
