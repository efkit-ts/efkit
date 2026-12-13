# @efkit/apidocs

[![npm](https://img.shields.io/npm/v/@efkit/apidocs/alpha)](https://www.npmjs.com/package/@efkit/apidocs)
[![GitHub](https://img.shields.io/badge/GitHub-efkit--ts%2Fefkit-181717?logo=github&logoColor=white)](https://github.com/efkit-ts/efkit/tree/next/packages/extensions/apidocs)

Serve application-wide OpenAPI and AsyncAPI JSON from resolved Efkit declarations.
The document readers and converters come from
`@efkit/schema/generators/documents`.

```sh
pnpm add @efkit/apidocs
```

```ts
import { UseAsyncApi } from "@efkit/apidocs/asyncapi";
import { UseOpenApi } from "@efkit/apidocs/openapi";
import { Module, UseModule } from "@efkit/core";
import { Get, UseHttp } from "@efkit/http";
import { HttpServerResponse } from "effect/http";

@Get("/users")
class Users {
  handle() {
    return HttpServerResponse.text("ok");
  }
}

@Module()
@UseHttp({ handlers: [Users] }, { server: { url: "/api" } })
class UsersModule {}

@Module()
@UseModule(UsersModule)
@UseOpenApi("/docs/")
@UseAsyncApi("/events/", {
  asyncapi: "3.0.0",
  info: { title: "Events", version: "1.0.0" },
  channels: {},
  operations: {},
})
class App {}
```

Register document decorators on the application root. Each path is a literal
GET route, relative to the root's HTTP prefix if it has one. In the example,
`/api/users`, `/docs/`, and `/events/` share one HTTP server. The docs routes
are omitted from their own output. OpenAPI discovers decorated HTTP handlers;
AsyncAPI discovers messaging consumers, not outbound publications.

An optional base specification is a parsed JSON object. Generated values
take precedence; base-only fields are kept. Colliding operations and component
schemas are replaced, not combined. If a format has no declarations, its base
is returned unchanged; without a base, the request fails.

For a custom format or endpoint policy, use `UseDocumentsApi({ path, adapter,
baseSpecs?, middleware?, errorHandlers? })` and register the adapter token on
the root with `UseLayer`. An `ApiAdapter` receives the read-only `ApiDoc` bundle
and the base, and returns a JSON object or a Promise of one. Successful
serialized documents are cached per endpoint for the application's lifetime; failed
generation or serialization is retried. Protect the documentation routes
with root or endpoint middleware. Feature-module guards protect those
modules' handlers, not root-owned documentation routes.
