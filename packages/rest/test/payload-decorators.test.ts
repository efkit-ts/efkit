import type { HttpEventContext } from "@efkit/http";
import { metadata } from "@efkit/core/extension";
import { EventModule } from "@efkit/events";
import { HttpMiddlewareId, HttpPayloadMiddleware } from "@efkit/http";
import { schemaMetadata } from "@efkit/schema";
import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { describe, expect, it } from "vitest";
import {
  Create,
  CreateQueryPayload,
  Delete,
  Read,
  ReadOne,
  Resource,
  Update,
} from "../src/index.js";
import { RestPayloadMiddleware } from "../src/middleware/rest-payload.js";

const Model = Schema.Struct({ id: Schema.String });
const Hotel = Resource(Model, { name: "hotel", plural: "hotels", id: Schema.FiniteFromString });
const Room = Resource(Model, { name: "room", plural: "rooms", parent: Hotel });
const Body = Schema.Struct({ count: Schema.FiniteFromString });
const Query = CreateQueryPayload(Schema.Struct({ level: Schema.FiniteFromString }));

type Options = Parameters<RestPayloadMiddleware["validate"]>[1];

function optionsFor(handler: typeof Handler): Options {
  const entry = EventModule.getMiddleware(handler).find(
    (registration) => registration.middleware === RestPayloadMiddleware,
  );
  expect(entry).toBeDefined();
  return entry!.parameters as Options;
}

class Handler {
  handle() {}
}

function validate(
  options: Options,
  params: Record<string, string>,
  request: Request,
  payload?: unknown,
) {
  const context = { request: HttpServerRequest.fromWeb(request), payload } as HttpEventContext;
  const run = new RestPayloadMiddleware().validate(context, options).pipe(
    Effect.provideService(HttpRouter.RouteContext, {
      params,
      route: {} as HttpRouter.Route<unknown, unknown>,
    }),
  ) as Effect.Effect<void, unknown>;
  return { context, run };
}

describe("CRUD payload declarations", () => {
  it("keeps body plans and replacement slots distinct from bodyless attachments", async () => {
    @Create(Room, Body)
    class CreateRoom extends Handler {}
    @Update(Room, Body, { responses: false })
    class UpdateRoom extends Handler {}
    @Read(Room, Query)
    class ListRooms extends Handler {}
    @ReadOne(Room, { responses: false })
    class FindRoom extends Handler {}
    @Delete(Room)
    class DeleteRoom extends Handler {}

    for (const handler of [CreateRoom, UpdateRoom, ListRooms, FindRoom, DeleteRoom]) {
      expect(optionsFor(handler)).not.toHaveProperty("responses");
    }
    for (const handler of [CreateRoom, UpdateRoom]) {
      const entries = EventModule.getMiddleware(handler);
      const http = entries.find((entry) => entry.middleware === HttpPayloadMiddleware)!;
      const rest = entries.find((entry) => entry.middleware === RestPayloadMiddleware)!;
      expect(entries.indexOf(rest)).toBeLessThan(entries.indexOf(http));
      expect(http).toMatchObject({ id: HttpMiddlewareId.payload, parameters: { body: Body } });
      expect(rest).toMatchObject({ id: HttpMiddlewareId.payload, replace: true });
      expect((rest.parameters as Options).body).toBe(http.parameters);
      expect((metadata.get(schemaMetadata.payload, handler) as { body: unknown }).body).toBe(Body);
    }
    for (const handler of [ListRooms, FindRoom, DeleteRoom]) {
      const entries = EventModule.getMiddleware(handler);
      expect(entries.some((entry) => entry.middleware === HttpPayloadMiddleware)).toBe(false);
      const rest = entries.find((entry) => entry.middleware === RestPayloadMiddleware)!;
      expect(rest.id).toBeUndefined();
      expect(rest.replace).toBeUndefined();
      expect((rest.parameters as Options).body).toBeUndefined();
    }
    expect(
      await Effect.runPromise(
        optionsFor(DeleteRoom).decodePath({ hotel_id: "12", room_id: "x" }) as Effect.Effect<
          unknown,
          unknown
        >,
      ),
    ).toEqual({ hotel_id: 12, room_id: "x" });
  });

  it("decodes predefined and custom query forms with their own wire semantics", async () => {
    const CustomQuery = Schema.Struct({ paging: Schema.String, sort: Schema.String });
    @Read(Room, Query)
    class Predefined extends Handler {}
    @Read(Room, CustomQuery, { responses: false })
    class Custom extends Handler {}
    const predefined = validate(
      optionsFor(Predefined),
      { hotel_id: "12" },
      new Request(
        "http://localhost/hotels/12/rooms?filter[level]=7&page[index]=1&page[size]=10&sort=-age,name",
      ),
    );
    await Effect.runPromise(predefined.run);
    expect(predefined.context.payload).toEqual({
      path: { hotel_id: 12 },
      query: { filter: { level: 7 }, paging: { index: 1, size: 10 }, sort: ["-age", "name"] },
    });
    expect(Object.isFrozen(predefined.context.payload)).toBe(true);
    const custom = validate(
      optionsFor(Custom),
      { hotel_id: "12" },
      new Request("http://localhost/hotels/12/rooms?paging=raw&sort=a,b"),
    );
    await Effect.runPromise(custom.run);
    expect(custom.context.payload).toEqual({
      path: { hotel_id: 12 },
      query: { paging: "raw", sort: "a,b" },
    });
    const previous = { existing: true };
    const invalid = validate(
      optionsFor(Predefined),
      { hotel_id: "12" },
      new Request("http://localhost/hotels/12/rooms?filter[level]=bad"),
      previous,
    );
    await expect(Effect.runPromise(invalid.run)).rejects.toBeDefined();
    expect(invalid.context.payload).toBe(previous);
  });

  it("publishes body and path together only after both validate", async () => {
    @Create(Room, Body)
    class CreateRoom extends Handler {}
    const options = optionsFor(CreateRoom);
    const request = (count: string) =>
      new Request("http://localhost/hotels/12/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ count }),
      });
    const previous = { existing: true };
    const invalidBody = validate(options, { hotel_id: "12" }, request("bad"), previous);
    await expect(Effect.runPromise(invalidBody.run)).rejects.toBeDefined();
    expect(invalidBody.context.payload).toBe(previous);
    const invalidPath = validate(options, { hotel_id: "bad" }, request("4"), previous);
    await expect(Effect.runPromise(invalidPath.run)).rejects.toBeDefined();
    expect(invalidPath.context.payload).toBe(previous);
    const valid = validate(options, { hotel_id: "12" }, request("4"));
    await Effect.runPromise(valid.run);
    expect(valid.context.payload).toEqual({ path: { hotel_id: 12 }, body: { count: 4 } });
    expect(Object.isFrozen(valid.context.payload)).toBe(true);
  });
});
