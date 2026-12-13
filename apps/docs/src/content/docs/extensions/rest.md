---
title: REST resources
description: Add schema-backed CRUD routes and response envelopes.
---

`@efkit/rest` turns a resource schema into typed CRUD routes. Install it
alongside `@efkit/http` and import the module that registers your handlers into
your [HTTP application](/get-started/first-http/).

## Nest rooms under a hotel

`name` names the item path segment and its `<name>_id` parameter. `plural`
names the collection and the prefix used by child resources. `parent` can
chain through multiple ancestors. A resource's `idSchema` decodes its path
parameter from text; it defaults to `Schema.String`. Use each resource's
data schema separately to describe its response.

```ts
import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import {
  Create,
  Delete,
  DomainError,
  DomainErrorHandler,
  ReadMany,
  ReadOne,
  Resource,
  Result,
  Update,
  type CreateContext,
  type DeleteContext,
  type ReadManyContext,
  type ReadOneContext,
  type UpdateContext,
} from "@efkit/rest";
import { Schema } from "effect";

const Id = Schema.FiniteFromString.check(Schema.isInt(), Schema.isGreaterThan(0));
const Hotel = Resource(Schema.Struct({ id: Schema.Int }), {
  name: "hotel",
  plural: "hotels",
  idSchema: Id,
});
const RoomData = Schema.Struct({ id: Schema.Int, name: Schema.NonEmptyString });
const Room = Resource(RoomData, {
  name: "room",
  plural: "rooms",
  idSchema: Id,
  parent: Hotel,
});
const RoomBody = Schema.Struct({ name: Schema.NonEmptyString });

const hotels = new Map<number, Map<number, typeof RoomData.Type>>([
  [42, new Map([[7, { id: 7, name: "Suite" }]])],
]);
let nextRoomId = 8;

function roomsFor(hotelId: number) {
  const rooms = hotels.get(hotelId);
  if (!rooms) throw new DomainError({ code: "hotel_not_found" });
  return rooms;
}

function findRoom(hotelId: number, roomId: number) {
  const room = roomsFor(hotelId).get(roomId);
  if (!room) throw new DomainError({ code: "room_not_found", details: `Room ${roomId}` });
  return room;
}

@ReadMany(Room)
class ListRooms {
  handle({ payload }: ReadManyContext<typeof Room>) {
    return Result.multiple([...roomsFor(payload.path.hotel_id).values()]);
  }
}

@ReadOne(Room)
class GetRoom {
  handle({ payload }: ReadOneContext<typeof Room>) {
    return Result.single(findRoom(payload.path.hotel_id, payload.path.room_id));
  }
}

@Create(Room, RoomBody)
class AddRoom {
  handle({ payload }: CreateContext<typeof Room, typeof RoomBody>) {
    const rooms = roomsFor(payload.path.hotel_id);
    const room = { id: nextRoomId++, ...payload.body };
    rooms.set(room.id, room);
    return Result.single(room);
  }
}

@Update(Room, RoomBody)
class RenameRoom {
  handle({ payload }: UpdateContext<typeof Room, typeof RoomBody>) {
    const { hotel_id, room_id } = payload.path;
    const room = { ...findRoom(hotel_id, room_id), ...payload.body };
    roomsFor(hotel_id).set(room_id, room);
    return Result.single(room);
  }
}

@Delete(Room)
class RemoveRoom {
  handle({ payload }: DeleteContext<typeof Room>) {
    const { hotel_id, room_id } = payload.path;
    if (!roomsFor(hotel_id).delete(room_id)) {
      throw new DomainError({ code: "room_not_found", details: `Room ${room_id}` });
    }
    return Result.empty();
  }
}

@Module()
@UseHttp({
  handlers: [ListRooms, GetRoom, AddRoom, RenameRoom, RemoveRoom],
  errorHandlers: [DomainErrorHandler],
})
export class RoomsModule {}
```

The sample stores rows in memory. Its routes are:

| Decorator  | Request                                  | Response                                                 |
| ---------- | ---------------------------------------- | -------------------------------------------------------- |
| `ReadMany` | `GET /hotels/:hotel_id/rooms`            | `200`, `Result.multiple(rows)` becomes `{ data: [...] }` |
| `ReadOne`  | `GET /hotels/:hotel_id/room/:room_id`    | `200`, `Result.single(row)` becomes `{ data: {...} }`    |
| `Create`   | `POST /hotels/:hotel_id/rooms`           | `201`, `Result.single(created)`                          |
| `Update`   | `PUT /hotels/:hotel_id/room/:room_id`    | `200`, `Result.single(updated)`                          |
| `Delete`   | `DELETE /hotels/:hotel_id/room/:room_id` | `204`, `Result.empty()`                                  |

Collection handlers receive `hotel_id`; item handlers receive both IDs. Each
is a `number` in `payload.path`. Invalid IDs such as `0` or `abc` produce a
`400` before the handler runs. A valid ID for a missing room reaches the
handler; the registered `DomainErrorHandler` maps its error to `422` and a JSON
body such as `{ "error": { "name": "DomainError", "code": "room_not_found",
"details": "Room 99" } }`.

## Send different request content types

`Create` and `Update` use the HTTP body parser for the request's `Content-Type`,
then validate the parsed value against the body schema. The built-in parsers
read `application/json` and `application/*+json` as JSON,
`application/x-www-form-urlencoded` as string fields, and `text/plain` as a
string (use a string schema for that body). Missing or unsupported content
types fail validation. See [HTTP payloads](/capabilities/http/) for custom
parsers and declaring a fixed media type on an HTTP route.

With the sample module running, send JSON to create a room and form data to
rename the seeded room:

```sh
curl -i http://localhost:3000/hotels/42/rooms \
  -H 'Content-Type: application/json' --data '{"name":"Twin"}'
curl -i -X PUT http://localhost:3000/hotels/42/room/7 \
  -H 'Content-Type: application/x-www-form-urlencoded' --data 'name=Family%20Suite'
```

Both use `RoomBody`; the handler sees the same `payload.body.name` string.
The default response is JSON regardless of which request parser ran.

## Filter, page, and sort a collection

Replace `ListRooms` in `UseHttp.handlers` with this handler. `CreateQueryPayload`
decodes bracketed `filter` and `page` fields and comma-separated `sort`.
`page[index]` and `page[size]` are positive integers; the decoded key is
`paging`, and indices start at 1.

```ts
import { CreateQueryPayload } from "@efkit/rest";

const RoomsQuery = CreateQueryPayload(Schema.Struct({ name: Schema.String }));

@ReadMany(Room, RoomsQuery)
class QueryRooms {
  handle({ payload }: ReadManyContext<typeof Room, typeof RoomsQuery>) {
    const { filter, paging, sort } = payload.query;
    const matches = [...roomsFor(payload.path.hotel_id).values()].filter(
      (room) => !filter || room.name.includes(filter.name),
    );
    if (sort) {
      const [field] = sort;
      if (sort.length !== 1 || (field !== "name" && field !== "-name")) {
        throw new DomainError({ code: "unsupported_room_sort" });
      }
      const direction = field === "-name" ? -1 : 1;
      matches.sort((a, b) => direction * a.name.localeCompare(b.name));
    }
    const offset = paging ? (paging.index - 1) * paging.size : 0;
    const rows = paging ? matches.slice(offset, offset + paging.size) : matches;
    return Result.multiple(rows, matches.length);
  }
}
```

```sh
curl --globoff 'http://localhost:3000/hotels/42/rooms?filter[name]=Suite&page[index]=1&page[size]=10&sort=-name'
```

The handler filters, sorts, and pages the data. On a fresh run, Efkit builds
this envelope:

```json
{
  "data": [{ "id": 7, "name": "Suite" }],
  "metadata": { "pageIndex": 1, "pageSize": 10, "total": 1, "orderBy": { "name": "DESC" } }
}
```

`metadata` appears when the standard query includes paging or sorting.
`total`, when provided, counts all matching rows before paging. To decode a
flat query such as `?limit=10`, pass your own schema directly to `ReadMany`
and use `ReadManyContext<typeof Room, typeof YourQuery>`.

## Return a different response

Replace `GetRoom` in the sample with this handler to serve the name as
`text/plain`. `{ response: false }` leaves path and payload validation in place
and lets the application supply its own response.

```ts
import { HttpServerResponse } from "effect/http";

@ReadOne(Room, { response: false })
class RoomName {
  handle({ payload }: ReadOneContext<typeof Room>) {
    return HttpServerResponse.text(findRoom(payload.path.hotel_id, payload.path.room_id).name);
  }
}
```

For a different JSON status or schema, use `{ response: false }` with
`@Response(schema, { status })` from `@efkit/schema/http` and return the value
that schema describes. See [API documents](/extensions/api-documents/) to serve
OpenAPI from the route declarations.

See the [`@efkit/rest` reference](/api/rest/) and the
[HTTP lifecycle](/capabilities/http/).
