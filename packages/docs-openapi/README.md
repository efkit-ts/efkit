# @efkit/docs-openapi

Register an ordinary HTTP handler that serves the application's OpenAPI document:

```ts
import { Module, UseModule } from "@efkit/core";
import { UseOpenApi } from "@efkit/docs-openapi";
import { httpOpenApiAdapter } from "@efkit/schema-cli/openapi";
import { OrdersModule } from "./orders.module.js";

@Module()
@UseModule(OrdersModule)
@UseOpenApi({ adapter: httpOpenApiAdapter, module: OrdersModule })
class AppModule {}
```

`path` defaults to `/openapi.json`. Omit `module` to include all HTTP route
declarations in the application, including the documentation route. When supplied,
`module` selects routes declared by that module and must belong to the application.
The adapter generates from the application's resolved composition snapshot, so
injected HTTP options contribute to the document. The CLI instead inspects
declarations without booting the application and skips injected options.

Successful serialized documents are cached per application, adapter and selected
module. Generation or serialization errors are not cached and propagate through
the normal HTTP error handling. An unknown module or a selection with no HTTP
routes fails generation. Protect the endpoint with the same HTTP access controls
as any other route if its route and schema details should not be public. Pass
`middleware` and `errorHandlers` to `UseOpenApi` to register them in the declaring
module, where they also apply to its other handlers. The endpoint is subject to
that module's existing middleware.

The `DocumentAdapter` type from `@efkit/schema` accepts the snapshot and selected
module and returns a JSON-serializable document or a Promise of one. Concurrent
requests share an in-flight generation, and failures can be retried.
`httpOpenApiAdapter` uses the same HTTP OpenAPI generator as `schema:generate`.
