# @efkit/apidocs

Serve OpenAPI and AsyncAPI as JSON through the same HTTP server as the rest of
the application.

```sh
pnpm add @efkit/apidocs
```

```typescript
import { UseAsyncApi } from "@efkit/apidocs/asyncapi";
import { UseOpenApi } from "@efkit/apidocs/openapi";
import { Module } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/users")
class Users {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

const openApiBase = {
  openapi: "3.1.0",
  info: { title: "My API", version: "0.1.0" },
  servers: [{ url: "https://api.example.test" }],
  paths: {},
};
const asyncApiBase = {
  asyncapi: "3.0.0",
  info: { title: "My events", version: "0.1.0" },
  channels: {},
  operations: {},
};

@Module()
@UseHttp({ handlers: [Users] }, { server: { url: "/api" } })
@UseOpenApi("/docs/", openApiBase)
@UseAsyncApi("/events/", asyncApiBase)
class ApiModule {}
```

`GET /api/users` remains the business route. `GET /docs/` serves OpenAPI with
`/api/users`, but without either documentation route. `GET /events/` serves
`asyncApiBase` unchanged because this module has no messaging consumers.

Each shorthand selects declarations from its declaring module, using the
resolved application snapshot. The optional base is a JSON object, not a file
path. Generated fields win when objects merge recursively. Conflicting
operation and component schema definitions are replaced as a whole; arrays
are also replaced. With no matching declarations and no base, the request fails.

## Custom adapters

```typescript
import { UseDocumentsApi, type ApiAdapter } from "@efkit/apidocs";
import { createToken, Module, UseLayer } from "@efkit/core";

const CustomAdapter = createToken<ApiAdapter>("custom-docs");
const customAdapter: ApiAdapter = {
  generate({ owner }, baseSpecs) {
    return { ...baseSpecs, module: owner.name };
  },
};

@Module()
@UseLayer(CustomAdapter, customAdapter)
@UseDocumentsApi({
  path: "/custom/",
  adapter: CustomAdapter,
  baseSpecs: { info: { title: "Custom" } },
})
class CustomDocsModule {}
```

The adapter receives `ApiDoc` (`graph` and `owner`) and the registration's base
object. Treat both inputs as read-only. `generate` can return a JSON object or a
promise of one.

The path must be an absolute literal route, including any trailing slash.
`UseDocumentsApi` accepts optional HTTP `middleware` and `errorHandlers`.
Application and owner middleware still run, including on cache hits. Each
registration caches only successful serialized JSON for that application,
sharing in-flight generation between requests and retrying failures.
