# @effex/graphql-apollo

`apollo({ schema, path?, replaceResolvers? })` creates an
Apollo RPC adapter definition for [`UseGraphql`](../graphql/README.md).
It registers HTTP handlers on the shared `HttpModule`; provide an Effect
`HttpServer` layer from the host.

`schema` is optional: omit it to compile handlers' Effect schema declarations.
The default path is `/graphql`.
Apollo's landing page is disabled and the JSON request body limit is 1 MiB.
The limit applies after gzip, deflate or Brotli decompression.
Apollo stops when the application scope closes.

Before passing a schema with root resolvers, read the
[resolver replacement requirements](../graphql/README.md).
