# @efkit/docs-openapi

Register an ordinary HTTP handler that serves the application's OpenAPI document:

```ts
import { Module } from "@efkit/core";
import { UseOpenApi } from "@efkit/docs-openapi";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/orders")
class Orders {
  handle() {
    return HttpServerResponse.text("orders");
  }
}

@Module()
@UseHttp({ handlers: [Orders], server: { url: "/api/v1" } })
@UseOpenApi("/docs")
class OrdersModule {}
```

The route is `GET /docs`, independent of the declaring module's HTTP server
prefix. `UseOpenApi()` defaults to `/openapi.json`;
it includes all HTTP route declarations in the application, including the
documentation route. The document is generated from the application's resolved
composition snapshot. The CLI instead inspects declarations without booting the
application and skips injected options.

For module selection, a custom adapter or endpoint-specific policy, use the
shared decorator:

```ts
import { Module, UseModule } from "@efkit/core";
import { openApiAdapter } from "@efkit/schema-cli/openapi";
import { UseApiDocument } from "@efkit/schema/extension";

@Module()
@UseModule(OrdersModule)
@UseApiDocument({ adapter: openApiAdapter, module: OrdersModule, path: "/docs" })
class DocumentationModule {}
```

Omit `module` to include the whole application. A selected module must belong to
the application. `UseApiDocument` accepts `middleware` and `errorHandlers` and
defaults to the adapter's path, or `/api-document.json` for an adapter without one.
It registers an `ApiDocumentModule` to own the route.

Successful serialized documents are cached per application, adapter and selected
module. Generation or serialization errors are not cached and propagate through
the normal HTTP error handling. An unknown module or a selection with no HTTP
routes fails generation. Protect the endpoint with the same HTTP access controls
as any other route if its route and schema details should not be public.
The document module owns its HTTP route. Middleware and error handlers passed to
`UseApiDocument` apply to that route; middleware on the declaring module's
`UseHttp` does not. Application-wide HTTP middleware applies to both. Providers
needed by endpoint middleware or error handlers must be visible to the document
module, for example through a module imported with `{ shared: true }`.

The `DocumentAdapter` type from `@efkit/schema` accepts the snapshot and selected
module and returns a JSON-serializable document or a Promise of one. Concurrent
requests share an in-flight generation, and failures can be retried.
`openApiAdapter` uses the same HTTP OpenAPI generator as `schema:generate`.
