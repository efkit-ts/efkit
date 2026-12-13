---
title: API documents
description: Serve OpenAPI and AsyncAPI documents from application declarations.
---

`@efkit/apidocs` serves generated JSON through ordinary HTTP routes. Install
`@efkit/apidocs` and register the document decorators on the same application
root that imports your handlers. This example uses the `RoomsModule` from
[REST resources](/extensions/rest/):

```ts
import { UseAsyncApi } from "@efkit/apidocs/asyncapi";
import { UseOpenApi } from "@efkit/apidocs/openapi";
import { Module, UseModule } from "@efkit/core";
import { RoomsModule } from "./rooms.module.js";

@Module()
@UseModule(RoomsModule)
@UseOpenApi("/openapi.json", {
  info: { description: "Manage rooms by hotel." },
})
@UseAsyncApi("/asyncapi.json", {
  asyncapi: "3.0.0",
  info: { title: "Room events", version: "1.0.0" },
  channels: {},
  operations: {},
})
class AppModule {}
```

After starting the HTTP host, fetch the documents:

```sh
curl -fsS http://localhost:3000/openapi.json
curl -fsS http://localhost:3000/asyncapi.json
```

OpenAPI reads decorated HTTP handlers, including their declared request and
response schemas. AsyncAPI reads messaging consumers. Each endpoint is a
literal GET route relative to the root HTTP prefix, if there is one. The
document routes do not appear in the generated paths.

The second argument is an optional parsed base specification. Generated fields
take precedence: the OpenAPI title comes from the root module, and the base
adds its description. Generated operations and component schemas replace
conflicting entries. The example has no consumers, so its AsyncAPI endpoint
returns the supplied base unchanged. Without either declarations or a base,
generation fails.

Use `UseDocumentsApi` with an `ApiAdapter` for another JSON document. Successful
serialized documents are cached per endpoint for the application's lifetime.
Failed generation or serialization is retried on a later request. Protect the
endpoint with root or registration middleware; guards in a feature module
only apply to that module's own handlers.

## A custom adapter

An `ApiAdapter` is any object with one method:

```ts
import type { ApiDoc, ApiSpec } from "@efkit/apidocs";

interface ApiAdapter {
  generate(docs: ApiDoc, baseSpecs?: ApiSpec): ApiSpec | Promise<ApiSpec>;
}
```

`docs` carries the resolved HTTP and messaging declarations. The adapter
returns an object, which Efkit serializes. Provide its token on the root with
`UseLayer`; `UseDocumentsApi` also accepts `baseSpecs`, `middleware`, and
`errorHandlers`.

```ts
import { UseDocumentsApi, type ApiAdapter, type ApiDoc } from "@efkit/apidocs";
import { Module, UseLayer } from "@efkit/core";

class RouteCatalog implements ApiAdapter {
  generate(docs: ApiDoc) {
    return {
      title: docs.title,
      routes: docs.http.map(({ method, path }) => ({ method, path })),
    };
  }
}

@Module()
@UseLayer(RouteCatalog)
@UseDocumentsApi({ path: "/routes.json", adapter: RouteCatalog })
class AppModule {}
```

See the [`@efkit/apidocs` reference](/api/apidocs/), the
[OpenAPI entrypoint](/api/apidocs--openapi/), the
[AsyncAPI entrypoint](/api/apidocs--asyncapi/), and
[Write your extension](/extensions/write-your-extension/).
