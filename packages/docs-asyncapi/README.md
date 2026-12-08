# @efkit/docs-asyncapi

Register an ordinary HTTP handler that serves the application's AsyncAPI document:

```ts
import { Module, UseModule } from "@efkit/core";
import { UseAsyncApi } from "@efkit/docs-asyncapi";
import { OrdersModule } from "./orders.module.js";

@Module()
@UseModule(OrdersModule)
@UseAsyncApi("/asyncapi")
class AppModule {}
```

`UseAsyncApi()` defaults to `/asyncapi.json` and includes all messaging
declarations in the application. The route is independent of the declaring
module's HTTP server prefix. The document is generated from the application's resolved
composition snapshot using the same generator as `schema:generate`. The CLI
inspects declarations without booting the application and skips injected options.
The generator's messaging declaration and channel-selection behavior is
described in the [schema CLI README](../schema-cli/README.md).

For module selection, a custom adapter or endpoint-specific policy, use:

```ts
import { Module, UseModule } from "@efkit/core";
import { asyncApiAdapter } from "@efkit/schema-cli/asyncapi";
import { UseApiDocument } from "@efkit/schema/extension";

@Module()
@UseModule(OrdersModule)
@UseApiDocument({ adapter: asyncApiAdapter, module: OrdersModule, path: "/asyncapi" })
class DocumentationModule {}
```

Omit `module` to include the whole application. A selected module must belong to
the application. `UseApiDocument` accepts `middleware` and `errorHandlers` and
defaults to the adapter's path, or `/api-document.json` for an adapter without one.
It registers an `ApiDocumentModule` to own the route.

Successful serialized documents are cached per application, adapter and selected
module. Concurrent requests share an in-flight generation. Generation or
serialization errors are not cached and propagate through normal HTTP error
handling. An unknown module or a selection with no messaging declarations fails
generation. Protect the endpoint with the same HTTP access controls as any other
route if its messaging and schema details should not be public. The document
module owns its route: middleware and error handlers passed to `UseApiDocument`
apply to that route, while middleware on the declaring module's `UseHttp` does
not. Application-wide HTTP middleware applies to both. Providers needed by
endpoint middleware or error handlers must be visible to the document module,
for example through a module imported with `{ shared: true }`.

The `DocumentAdapter` type from `@efkit/schema` accepts the snapshot and selected
module and returns a JSON-serializable document or a Promise of one.
