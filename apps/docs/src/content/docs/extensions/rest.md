---
title: REST resources
description: Add schema-backed CRUD routes and response envelopes.
---

`@efkit/rest` composes HTTP routing and schema validation into CRUD decorators.
Define a resource, decorate handler classes, and register those handlers with
`UseHttp`.

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import {
  ReadMany,
  Resource,
  Result,
  type ReadManyContext,
  type RestGetManyHandler,
} from "@efkit/rest";
import { Schema } from "effect";

const Room = Resource(Schema.Struct({ id: Schema.String, name: Schema.String }), {
  name: "room",
  plural: "rooms",
});

@ReadMany(Room)
class ListRooms implements RestGetManyHandler<typeof Room> {
  handle(_context: ReadManyContext<typeof Room>) {
    return Result.multiple([{ id: "1", name: "Ada" }], 1);
  }
}

@Module()
@UseHttp({ handlers: [ListRooms] })
class RoomsModule {}
```

`ReadOne`, `ReadMany`, `Create`, `Update`, and `Delete` declare GET, POST, PUT,
and DELETE routes with decoded path, query, and body values. Resource parents
produce nested routes. IDs default to strings and can use another Effect
schema.

The default response is `{ data }`; collection results can include a total.
Delete returns 204. Pass `{ response: false }` to keep routing and payload
validation while supplying a custom response declaration or native
`HttpServerResponse`.

Register `DomainErrorHandler` in a module's `errorHandlers` to render
`DomainError` as a 422 response.

See the [`@efkit/rest` reference](/api/rest/) and the
[HTTP lifecycle](/capabilities/http/).
