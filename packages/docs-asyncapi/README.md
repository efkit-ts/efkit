# @efkit/docs-asyncapi

Register an ordinary HTTP handler that serves the application's AsyncAPI document:

```ts
import { Module, UseModule } from "@efkit/core";
import { UseAsyncApi } from "@efkit/docs-asyncapi";
import { asyncApiAdapter } from "@efkit/schema-cli/asyncapi";
import { OrdersModule } from "./orders.module.js";

@Module()
@UseModule(OrdersModule)
@UseAsyncApi({ adapter: asyncApiAdapter, module: OrdersModule })
class AppModule {}
```

`path` defaults to `/asyncapi.json`. Omit `module` to include all messaging
declarations in the application. When supplied, `module` selects declarations
owned by that module and must belong to the application. The adapter generates
from the application's resolved composition snapshot, using the same generator
and module-selection semantics as `schema:generate`. The CLI inspects
declarations without booting the application and skips injected options.
The generator's messaging declaration and channel-selection behavior is
described in the [schema CLI README](../schema-cli/README.md).

Successful serialized documents are cached per application, adapter and selected
module. Concurrent requests share an in-flight generation. Generation or
serialization errors are not cached and propagate through normal HTTP error
handling. An unknown module or a selection with no messaging declarations fails
generation. Protect the endpoint with the same HTTP access controls as any other
route if its messaging and schema details should not be public. Pass `middleware`
and `errorHandlers` to register them in the declaring module, where they also
apply to its other handlers. The endpoint is subject to that module's existing
middleware.

The `DocumentAdapter` type from `@efkit/schema` accepts the snapshot and selected
module and returns a JSON-serializable document or a Promise of one.
