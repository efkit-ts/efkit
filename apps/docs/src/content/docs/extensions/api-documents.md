---
title: API documents
description: Serve OpenAPI and AsyncAPI documents from application declarations.
---

`@efkit/apidocs` serves generated documents through ordinary HTTP routes.
Register its decorators on the application root:

```ts
import { UseAsyncApi } from "@efkit/apidocs/asyncapi";
import { UseOpenApi } from "@efkit/apidocs/openapi";
import { Module } from "@efkit/core";

@Module()
@UseOpenApi("/docs/")
@UseAsyncApi("/events/")
class AppModule {}
```

OpenAPI reads decorated HTTP handlers. AsyncAPI reads messaging consumers.
Each path is a literal GET route relative to the root HTTP prefix. The document
routes are omitted from their own output.

An optional parsed base specification contributes fields that generation does
not replace. Without declarations, the base is served unchanged; without
either declarations or a base, generation fails.

Use `UseDocumentsApi` with an `ApiAdapter` for another JSON document. Successful
serialized documents are cached for the application's lifetime. Generation and
serialization failures are retried. Attach middleware or error handlers to the
document endpoint when it needs access control or custom failure handling.

See the [`@efkit/apidocs` reference](/api/apidocs/), the
[OpenAPI entrypoint](/api/apidocs--openapi/), and the
[AsyncAPI entrypoint](/api/apidocs--asyncapi/).
