import type { ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module } from "@efkit/core";
import { EventPriority, Middleware, OnStage, UseMiddleware } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { Response as JsonResponse } from "@efkit/schema/http";
import { Cause, Deferred, Effect, Exit, Fiber, References, Schema, Stream } from "effect";
import { HttpEffect, HttpServer, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { describe, expect, it, vi } from "vitest";
import type {
  CreateContext,
  DeleteContext,
  ReadManyContext,
  ReadOneContext,
  RestCreateHandler,
  RestDeleteHandler,
  RestGetManyHandler,
  RestGetOneHandler,
  RestUpdateHandler,
  UpdateContext,
} from "../src/index.js";
import {
  Create,
  CreateQueryPayload,
  Delete,
  DomainError,
  DomainErrorHandler,
  ReadMany,
  ReadOne,
  Resource,
  Result,
  Update,
} from "../src/index.js";

type FetchHandler = ReturnType<typeof HttpEffect.toWebHandler>;
type Send = (path: string, init?: RequestInit) => Promise<Response>;

function withHttp(root: ModuleClass, test: (send: Send) => Promise<void>) {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const served = yield* Deferred.make<FetchHandler>();
        const server = HttpServer.make({
          address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 0),
          serve: (app, middleware) =>
            Deferred.succeed(served, HttpEffect.toWebHandler(app, middleware)).pipe(Effect.asVoid),
        });
        const fiber = yield* createApplication(root).pipe(
          Effect.provideService(HttpServer.HttpServer, server),
          Effect.forkScoped,
        );
        const result = yield* Effect.exit(
          Effect.raceFirst(
            Deferred.await(served).pipe(
              Effect.flatMap((fetch) =>
                Effect.promise(() =>
                  test((path, init) => fetch(new Request(`http://localhost${path}`, init))),
                ),
              ),
            ),
            Fiber.join(fiber).pipe(
              Effect.andThen(Effect.die(new Error("Application exited before the HTTP test"))),
            ),
          ),
        );
        yield* Fiber.interrupt(fiber);
        const exit = yield* Fiber.await(fiber);
        if (Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)) {
          return yield* Effect.failCause(exit.cause);
        }
        return yield* result;
      }),
    ).pipe(Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

function jsonRequest(method: "POST" | "PUT", body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } };
}

async function expectJson(response: Response, status: number, body: unknown) {
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toMatch(/^application\/json\b/u);
  expect(await response.json()).toStrictEqual(body);
}

const Room = Schema.Struct({ id: Schema.String, capacity: Schema.FiniteFromString });
const RoomBody = Schema.Struct({ capacity: Schema.FiniteFromString });
const Hotel = Resource(Schema.String, {
  name: "hotel",
  plural: "hotels",
  idSchema: Schema.FiniteFromString,
});
const Rooms = Resource(Room, { name: "room", plural: "rooms", parent: Hotel });
const room = { id: "suite", capacity: 12 };
const wireRoom = { id: "suite", capacity: "12" };

describe("REST resources over HTTP", () => {
  it("dispatches all five actions under a parent chain with decoded IDs and bodies", async () => {
    const observed = vi.fn<(payload: unknown) => void>();
    const Beds = Resource(Room, {
      name: "bed",
      plural: "beds",
      parent: Rooms,
      idSchema: Schema.FiniteFromString.check(Schema.isInt(), Schema.isGreaterThan(0)),
    });

    @ReadMany(Beds)
    class ListBeds implements RestGetManyHandler<typeof Beds> {
      handle({ payload }: ReadManyContext<typeof Beds>) {
        observed(payload);
        return Result.multiple([room]);
      }
    }
    @ReadOne(Beds)
    class ReadBed implements RestGetOneHandler<typeof Beds> {
      async handle({ payload }: ReadOneContext<typeof Beds>) {
        observed(payload);
        return Result.single({ ...room, id: String(payload.path.bed_id) });
      }
    }
    @Create(Beds, RoomBody)
    class CreateBed implements RestCreateHandler<typeof Beds, typeof RoomBody> {
      handle({ payload }: CreateContext<typeof Beds, typeof RoomBody>) {
        return Effect.sync(() => {
          observed(payload);
          return Result.single({ id: "new", ...payload.body });
        });
      }
    }
    @Update(Beds, RoomBody)
    class UpdateBed implements RestUpdateHandler<typeof Beds, typeof RoomBody> {
      handle({ payload }: UpdateContext<typeof Beds, typeof RoomBody>) {
        observed(payload);
        return Result.single({ id: String(payload.path.bed_id), ...payload.body });
      }
    }
    @Delete(Beds)
    class DeleteBed implements RestDeleteHandler<typeof Beds> {
      *handle({ payload }: DeleteContext<typeof Beds>) {
        yield* Effect.sync(() => observed(payload));
        return Result.empty();
      }
    }
    @Module()
    @UseHttp({ handlers: [ListBeds, ReadBed, CreateBed, UpdateBed, DeleteBed] })
    class Root {}

    const prefix = "/hotels/42/rooms/east";
    const collection = `${prefix}/beds`;
    const individual = `${prefix}/bed/7`;
    await withHttp(Root, async (send) => {
      expect((await send("/hotels/not-a-number/rooms/east/beds")).status).toBe(400);
      expect((await send(`${prefix}/bed/0`)).status).toBe(400);
      expect((await send(collection, jsonRequest("POST", { capacity: "NaN" }))).status).toBe(400);
      expect((await send(individual, jsonRequest("PUT", {}))).status).toBe(400);
      expect(observed).not.toHaveBeenCalled();

      await expectJson(await send(collection), 200, { data: [wireRoom] });
      await expectJson(await send(individual), 200, { data: { ...wireRoom, id: "7" } });
      await expectJson(await send(collection, jsonRequest("POST", { capacity: "8" })), 201, {
        data: { id: "new", capacity: "8" },
      });
      await expectJson(await send(individual, jsonRequest("PUT", { capacity: "16" })), 200, {
        data: { id: "7", capacity: "16" },
      });
      const deleted = await send(individual, { method: "DELETE" });
      expect(deleted.status).toBe(204);
      expect((await deleted.arrayBuffer()).byteLength).toBe(0);
      const parents = { hotel_id: 42, room_id: "east" };
      const path = { ...parents, bed_id: 7 };
      expect(observed.mock.calls).toStrictEqual([
        [{ path: parents }],
        [{ path }],
        [{ path: parents, body: { capacity: 8 } }],
        [{ path, body: { capacity: 16 } }],
        [{ path }],
      ]);
    });
  });

  it("uses the resource name as the collection path when no plural is supplied", async () => {
    const Widget = Resource(Schema.String, "widget");
    const Device = Resource(Schema.String, { name: "device" });
    @ReadMany(Widget)
    class ListWidgets {
      handle() {
        return Result.multiple(["widget"]);
      }
    }
    @ReadOne(Widget)
    class GetWidget {
      handle({ payload }: ReadOneContext<typeof Widget>) {
        return Result.single(payload.path.widget_id);
      }
    }
    @ReadMany(Device)
    class ListDevices {
      handle() {
        return Result.multiple(["device"]);
      }
    }
    @Module()
    @UseHttp({ handlers: [ListWidgets, GetWidget, ListDevices] })
    class Root {}

    await withHttp(Root, async (send) => {
      await expectJson(await send("/widget"), 200, { data: ["widget"] });
      await expectJson(await send("/widget/007"), 200, { data: "007" });
      await expectJson(await send("/device"), 200, { data: ["device"] });
    });
  });

  it("rejects duplicate parameter names across non-adjacent ancestors", () => {
    expect(() => Resource(Room, { name: "hotel", plural: "lodgings", parent: Rooms })).toThrow(
      "Duplicate resource path parameter: hotel_id",
    );
  });

  it("decodes standard list queries and adds only applicable response metadata", async () => {
    const query = CreateQueryPayload(
      Schema.Struct({
        role: Schema.ArrayEnsure(Schema.String),
        "0": Schema.optionalKey(Schema.String),
        "01": Schema.optionalKey(Schema.String),
        group: Schema.optionalKey(
          Schema.Struct({
            team: Schema.Struct({
              member: Schema.Struct({ name: Schema.Struct({ prefix: Schema.String }) }),
            }),
          }),
        ),
      }),
    );
    const observed = vi.fn<(payload: unknown) => void>();
    @ReadMany(Rooms, query)
    class ListRooms {
      handle({ payload }: ReadManyContext<typeof Rooms, typeof query>) {
        observed(payload);
        switch (payload.query.paging?.index) {
          case 2:
            return Result.multiple([], 0);
          case 3:
            return Result.multiple([room]);
          default:
            return Result.multiple([room], 99);
        }
      }
    }
    @Module()
    @UseHttp({ handlers: [ListRooms] })
    class Root {}

    const collection = "/hotels/42/rooms";
    await withHttp(Root, async (send) => {
      for (const invalid of [
        "page[index]=0&page[size]=10",
        "page[index]=1&page[size]=1.5",
        "page[index]=1",
        "sort=-age,,name",
        "filter[role]=%E0%A4%A",
        "filter=guest&filter[role]=admin",
        "filter[role]=admin&filter=guest",
        "filter[constructor]=x",
        "filter[role=x",
        "filter[group][team][member][name][prefix][extra]=x",
      ]) {
        expect((await send(`${collection}?${invalid}`)).status, invalid).toBe(400);
      }
      expect(observed).not.toHaveBeenCalled();

      const sortedPage = [
        "filter%5Brole%5D=admin",
        "filter[role]=editor",
        "filter[group][team][member][name][prefix]=A+B",
        "page[index]=1",
        "page[size]=10",
        "sort=-age,name",
      ].join("&");
      await expectJson(await send(`${collection}?${sortedPage}`), 200, {
        data: [wireRoom],
        metadata: {
          pageIndex: 1,
          pageSize: 10,
          total: 99,
          orderBy: { age: "DESC", name: "ASC" },
        },
      });
      expect(observed).toHaveBeenLastCalledWith({
        path: { hotel_id: 42 },
        query: {
          filter: {
            role: ["admin", "editor"],
            group: { team: { member: { name: { prefix: "A B" } } } },
          },
          paging: { index: 1, size: 10 },
          sort: ["-age", "name"],
        },
      });
      await expectJson(await send(`${collection}?page[index]=2&page[size]=10`), 200, {
        data: [],
        metadata: { pageIndex: 2, pageSize: 10, total: 0 },
      });
      await expectJson(await send(`${collection}?page[index]=3&page[size]=10`), 200, {
        data: [wireRoom],
        metadata: { pageIndex: 3, pageSize: 10 },
      });
      await expectJson(await send(`${collection}?sort=-name`), 200, {
        data: [wireRoom],
        metadata: { total: 99, orderBy: { name: "DESC" } },
      });
      await expectJson(await send(`${collection}?filter[role]=guest`), 200, { data: [wireRoom] });
      expect(observed).toHaveBeenLastCalledWith({
        path: { hotel_id: 42 },
        query: { filter: { role: ["guest"] } },
      });
      await expectJson(
        await send(`${collection}?filter[role]=%25E0&filter[0]=x&filter[01]=y`),
        200,
        { data: [wireRoom] },
      );
      expect(observed).toHaveBeenLastCalledWith({
        path: { hotel_id: 42 },
        query: { filter: { role: ["%E0"], "0": "x", "01": "y" } },
      });
      await expectJson(await send(collection), 200, { data: [wireRoom] });
    });
  });

  it("decodes custom queries without automatic paging or sort metadata", async () => {
    const custom = Schema.Struct({ page: Schema.FiniteFromString, sort: Schema.String });
    const observed = vi.fn<(query: typeof custom.Type) => void>();
    @ReadMany(Rooms, custom)
    class ListRooms implements RestGetManyHandler<typeof Rooms, typeof custom> {
      handle({ payload }: ReadManyContext<typeof Rooms, typeof custom>) {
        observed(payload.query);
        return Result.multiple([room], 99);
      }
    }
    @Module()
    @UseHttp({ handlers: [ListRooms] })
    class Root {}

    await withHttp(Root, async (send) => {
      expect((await send("/hotels/42/rooms?page=no&sort=-name")).status).toBe(400);
      expect(observed).not.toHaveBeenCalled();
      await expectJson(await send("/hotels/42/rooms?page=2&sort=-name"), 200, { data: [wireRoom] });
      expect(observed).toHaveBeenCalledExactlyOnceWith({ page: 2, sort: "-name" });
    });
  });

  it("serializes then envelops responses with isolated state across concurrent requests", async () => {
    const query = CreateQueryPayload(Schema.Struct({}));
    type Context = ReadManyContext<typeof Rooms, typeof query>;
    const firstSerialized = Promise.withResolvers<boolean>();
    const releaseFirst = Promise.withResolvers<void>();
    const stages: string[] = [];

    @Middleware()
    class ObserveResponse {
      @OnStage(HttpRequestLifecycle, "guard")
      guard(context: HttpEventContext) {
        expect(context.payload).toBeUndefined();
        stages.push("guard");
      }

      @OnStage(HttpRequestLifecycle, "result", { priority: EventPriority.LAST })
      async result(context: Context) {
        const { hotel_id: id } = context.payload.path;
        const response = context.result;
        if (!HttpServerResponse.isHttpServerResponse(response)) {
          throw new Error("Expected the result serializer to have produced an HTTP response");
        }
        await expectJson(HttpServerResponse.toWeb(response), 200, {
          data: [{ ...wireRoom, id: String(id) }],
          total: id,
        });
        stages.push(`result:${id}`);
        if (id === 1) {
          firstSerialized.resolve(true);
          await releaseFirst.promise;
        }
      }

      @OnStage(HttpRequestLifecycle, "response")
      async response(context: Context) {
        const { hotel_id: id } = context.payload.path;
        const response = context.result;
        if (!HttpServerResponse.isHttpServerResponse(response)) {
          throw new Error("Expected an HTTP response after the REST envelope hook");
        }
        await expectJson(HttpServerResponse.toWeb(response), 200, {
          data: [{ ...wireRoom, id: String(id) }],
          metadata: { pageIndex: id, pageSize: 10, total: id },
        });
        stages.push(`response:${id}`);
      }
    }
    @ReadMany(Rooms, query)
    @UseMiddleware(ObserveResponse)
    class ListRooms {
      handle({ payload }: Context) {
        const id = payload.path.hotel_id;
        stages.push(`handle:${id}`);
        return Result.multiple([{ ...room, id: String(id) }], id);
      }
    }
    @Module()
    @UseHttp({ handlers: [ListRooms] })
    class Root {}

    await withHttp(Root, async (send) => {
      const first = send("/hotels/1/rooms?page[index]=1&page[size]=10");
      try {
        expect(await Promise.race([firstSerialized.promise, first.then(() => false)])).toBe(true);
        await expectJson(await send("/hotels/2/rooms?page[index]=2&page[size]=10"), 200, {
          data: [{ ...wireRoom, id: "2" }],
          metadata: { pageIndex: 2, pageSize: 10, total: 2 },
        });
      } finally {
        releaseFirst.resolve();
      }
      await expectJson(await first, 200, {
        data: [{ ...wireRoom, id: "1" }],
        metadata: { pageIndex: 1, pageSize: 10, total: 1 },
      });
      expect(stages).toEqual([
        "guard",
        "handle:1",
        "result:1",
        "guard",
        "handle:2",
        "result:2",
        "response:2",
        "response:1",
      ]);
    });
  });

  it("preserves native text and streams without the REST response envelope", async () => {
    @ReadOne(Rooms)
    class TextRoom implements HttpEventHandler {
      handle() {
        return HttpServerResponse.text("room text", { status: 202, headers: { "x-room": "text" } });
      }
    }
    @ReadMany(Rooms, CreateQueryPayload(Schema.Struct({})))
    class StreamRooms implements HttpEventHandler {
      handle() {
        return HttpServerResponse.stream(Stream.encodeText(Stream.make("room ", "stream")), {
          status: 206,
          headers: { "content-type": "text/plain", "x-room": "stream" },
        });
      }
    }
    @Module()
    @UseHttp({ handlers: [TextRoom, StreamRooms] })
    class Root {}

    await withHttp(Root, async (send) => {
      const text = await send("/hotels/42/room/suite");
      expect(text.status).toBe(202);
      expect(text.headers.get("content-type")).toMatch(/^text\/plain\b/u);
      expect(text.headers.get("x-room")).toBe("text");
      expect(await text.text()).toBe("room text");

      const stream = await send("/hotels/42/rooms?page[index]=1&page[size]=2&sort=-id");
      expect(stream.status).toBe(206);
      expect(stream.headers.get("content-type")).toBe("text/plain");
      expect(stream.headers.get("x-room")).toBe("stream");
      expect(await stream.text()).toBe("room stream");
    });
  });

  it("supports custom response declarations without disabling REST payload validation", async () => {
    const created = vi.fn<(capacity: number) => void>();
    const reply = Schema.Struct({ accepted: Schema.Boolean });
    @Create(Rooms, RoomBody, { response: false })
    @JsonResponse(reply, { status: 202 })
    class CustomCreateRoom {
      handle({ payload }: CreateContext<typeof Rooms, typeof RoomBody>) {
        created(payload.body.capacity);
        return { accepted: true };
      }
    }
    @Delete(Rooms, { response: false })
    class CustomDeleteRoom {
      handle() {
        return HttpServerResponse.text("queued", { status: 202 });
      }
    }
    @Get("/ordinary")
    @JsonResponse(reply)
    class OrdinaryHandler {
      handle() {
        return { accepted: false };
      }
    }
    @Module()
    @UseHttp({ handlers: [CustomCreateRoom, CustomDeleteRoom, OrdinaryHandler] })
    class Root {}

    await withHttp(Root, async (send) => {
      const collection = "/hotels/42/rooms";
      expect((await send(collection, jsonRequest("POST", {}))).status).toBe(400);
      expect(created).not.toHaveBeenCalled();
      await expectJson(await send(collection, jsonRequest("POST", { capacity: "6" })), 202, {
        accepted: true,
      });
      expect(created).toHaveBeenCalledExactlyOnceWith(6);
      const deleted = await send("/hotels/42/room/suite", { method: "DELETE" });
      expect(deleted.status).toBe(202);
      expect(await deleted.text()).toBe("queued");
      await expectJson(await send("/ordinary"), 200, { accepted: false });
    });
  });

  it("handles only domain errors and only when explicitly registered", async () => {
    const Booking = Resource(Room, { name: "booking", idSchema: Schema.FiniteFromString });
    const attempted = vi.fn<(id: number) => void>();
    @ReadOne(Booking)
    class GetBooking implements RestGetOneHandler<typeof Booking> {
      handle({ payload }: ReadOneContext<typeof Booking>) {
        const id = payload.path.booking_id;
        attempted(id);
        if (id === 1) {
          throw new DomainError({ code: "unavailable", details: "Booking closed" });
        }
        if (id === 2) {
          return Effect.fail(new DomainError({ code: "expired" }));
        }
        throw new Error("unrelated failure");
      }
    }
    @Module()
    @UseHttp({ handlers: [GetBooking] })
    class WithoutErrorHandler {}
    @Module()
    @UseHttp({ handlers: [GetBooking], errorHandlers: [DomainErrorHandler] })
    class WithErrorHandler {}

    await withHttp(WithoutErrorHandler, async (send) => {
      const response = await send("/booking/1");
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("");
    });
    attempted.mockClear();
    await withHttp(WithErrorHandler, async (send) => {
      expect((await send("/booking/invalid")).status).toBe(400);
      expect(attempted).not.toHaveBeenCalled();
      await expectJson(await send("/booking/1"), 422, {
        error: { name: "DomainError", code: "unavailable", details: "Booking closed" },
      });
      await expectJson(await send("/booking/2"), 422, {
        error: { name: "DomainError", code: "expired" },
      });
      const unexpected = await send("/booking/3");
      expect(unexpected.status).toBe(500);
      expect(await unexpected.text()).toBe("");
    });
  });
});
