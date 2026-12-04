# @efkit/graphql-yoga

`yoga({ schema, path?, replaceResolvers? })` creates a Yoga RPC adapter definition
for [`UseGraphql`](../graphql/README.md). It registers HTTP handlers on the
shared `HttpModule`; provide an Effect `HttpServer` layer from the host.

`schema` is optional: omit it to compile handlers' Effect schema declarations.
The default path is `/graphql`.
GraphiQL and the landing page are disabled; the request body limit is 1 MiB.
Yoga is disposed on scope release and does not install process-exit handlers.

Before passing a schema with root resolvers, read the
[resolver replacement requirements](../graphql/README.md).
