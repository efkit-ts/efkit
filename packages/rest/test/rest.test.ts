import type { ModuleClass } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { Scope } from "effect";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { Middleware, OnError, OnStage, UseMiddleware } from "@efkit/events";
import { Get, HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { httpOpenApiAdapter } from "@efkit/schema-cli/openapi";
import { Response } from "@efkit/schema/http";
import { Data, Deferred, Effect, References, Schema, Stream } from "effect";
import { HttpEffect, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as NetAddress from "effect/net/NetAddress";
import { expect, expectTypeOf, it, vi } from "vitest";
import type {
  CreateContext,
  DeleteContext,
  ReadManyContext,
  ReadManyResult,
  ReadOneContext,
  ResourceOptions,
  UpdateContext,
} from "../src/index.js";
import {
  BusinessError,
  BusinessErrorHandler,
  Create,
  CreateQueryPayload,
  Delete,
  ReadMany,
  ReadOne,
  Resource,
  Result,
  Update,
} from "../src/index.js";

type NativeResponse = HttpServerResponse.HttpServerResponse;
type App = Effect.Effect<
  NativeResponse,
  unknown,
  HttpServerRequest.HttpServerRequest | Scope.Scope
>;

function withHttp(root: ModuleClass, test: (app: App) => Effect.Effect<void, unknown>) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const ready = yield* Deferred.make<App>();
      const server = HttpServer.make({
        address: NetAddress.inetAddressFromIpStringUnsafe("127.0.0.1", 3000),
        serve: (app) => Deferred.succeed(ready, app).pipe(Effect.asVoid),
      });
      yield* Effect.raceFirst(
        Deferred.await(ready).pipe(Effect.flatMap(test)),
        createApplication(root).pipe(Effect.provideService(HttpServer.HttpServer, server)),
      );
    }).pipe(Effect.scoped, Effect.provideService(References.MinimumLogLevel, "None")),
  );
}

function send(app: App, path: string, init?: RequestInit) {
  return Effect.scoped(
    Effect.gen(function* () {
      const sent = yield* Deferred.make<NativeResponse>();
      const request = HttpServerRequest.fromWeb(new Request(`http://localhost${path}`, init));
      yield* HttpEffect.toHandled(app, (_, response) => Deferred.succeed(sent, response)).pipe(
        Effect.provideService(HttpServerRequest.HttpServerRequest, request),
        Effect.exit,
      );
      return yield* Deferred.await(sent);
    }),
  );
}

const json = (response: NativeResponse) =>
  Effect.promise(() => HttpServerResponse.toWeb(response).json());
const text = (response: NativeResponse) =>
  Effect.promise(() => HttpServerResponse.toWeb(response).text());
const Hotel = Resource(Schema.Struct({ id: Schema.Number }), {
  name: "hotel",
  plural: "hotels",
  idSchema: Schema.FiniteFromString,
});
const Entity = Schema.Struct({ id: Schema.String, name: Schema.String });
const Room = Resource(Entity, { name: "room", plural: "rooms", parent: Hotel });
const Bed = Resource(Entity, { name: "bed", parent: Room });
const RoomQuery = CreateQueryPayload(
  Schema.Struct({
    role: Schema.Array(Schema.String),
  }),
);
const Path = "/hotels/42";
const ada = { id: "1", name: "Ada" };
const Body = Schema.Struct({ name: Schema.String, age: Schema.FiniteFromString });

it("composes all CRUD routes and declares their payload and response schemas headlessly", async () => {
  const seen: unknown[] = [];
  @ReadMany(Room, RoomQuery)
  class List {
    handle({
      payload,
    }: ReadManyContext<typeof Room, typeof RoomQuery>): ReadManyResult<typeof Room> {
      expectTypeOf(payload.path).toEqualTypeOf<{ readonly hotel_id: number }>();
      expectTypeOf(payload.query.paging?.index).toEqualTypeOf<number | undefined>();
      seen.push(payload);
      return Result.multiple([ada], 99);
    }
  }
  @ReadOne(Bed)
  class Read {
    handle({ payload }: ReadOneContext<typeof Bed>) {
      expectTypeOf(payload.path).toEqualTypeOf<{
        readonly hotel_id: number;
        readonly room_id: string;
        readonly bed_id: string;
      }>();
      return Result.single({
        id: payload.path.bed_id,
        name: `${payload.path.hotel_id}/${payload.path.room_id}`,
      });
    }
  }
  @Create(Room, Body)
  class Add {
    handle({ payload }: CreateContext<typeof Room, typeof Body>) {
      expectTypeOf(payload.body.age).toEqualTypeOf<number>();
      return Result.single({
        id: `${payload.path.hotel_id}:${payload.body.age}`,
        name: payload.body.name,
      });
    }
  }
  @Update(Room, Body)
  class Replace {
    handle({ payload }: UpdateContext<typeof Room, typeof Body>) {
      return Result.single({ id: payload.path.room_id, name: payload.body.name });
    }
  }
  @Delete(Room)
  class Remove {
    handle({ payload }: DeleteContext<typeof Room>) {
      seen.push(payload);
      return Result.empty();
    }
  }
  const Person = Resource(Entity, "person");
  @ReadMany(Person)
  class People {
    handle({ payload }: ReadManyContext<typeof Person>) {
      expect(payload.path).toEqual({});
      return Result.multiple([ada]);
    }
  }
  @ReadOne(Person)
  class FindPerson {
    handle({ payload }: ReadOneContext<typeof Person>) {
      return Result.single({ ...ada, id: payload.path.person_id });
    }
  }
  @Module()
  @UseHttp({ handlers: [List, Read, Add, Replace, Remove, People, FindPerson] })
  class Root {}

  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(
        app,
        `${Path}/rooms?filter[role]=admin&filter[role]=editor&page[index]=1&page[size]=10&sort=-age,name`,
      );
      expect(response.status).toBe(200);
      expect(seen).toEqual([
        {
          path: { hotel_id: 42 },
          query: {
            filter: { role: ["admin", "editor"] },
            paging: { index: 1, size: 10 },
            sort: ["-age", "name"],
          },
        },
      ]);
      expect(yield* json(response)).toEqual({
        data: [ada],
        metadata: { pageIndex: 1, pageSize: 10, total: 99, orderBy: { age: "DESC", name: "ASC" } },
      });
      expect((yield* send(app, "/hotels/nope/rooms")).status).toBe(400);
      expect((yield* send(app, "/hotels/nope/room/1", { method: "DELETE" })).status).toBe(400);
      expect(seen).toHaveLength(1);
      expect(yield* json(yield* send(app, `${Path}/rooms/a/bed/b`))).toEqual({
        data: { id: "b", name: "42/a" },
      });
      expect(yield* json(yield* send(app, "/person"))).toEqual({ data: [ada] });
      expect(yield* json(yield* send(app, "/person/abc"))).toEqual({ data: { ...ada, id: "abc" } });
      const body = JSON.stringify({ name: "Grace", age: "19" });
      const headers = { "content-type": "application/json" };
      const created = yield* send(app, `${Path}/rooms`, { method: "POST", body, headers });
      expect(created.status).toBe(201);
      expect(yield* json(created)).toEqual({ data: { id: "42:19", name: "Grace" } });
      const updated = yield* send(app, `${Path}/room/1`, { method: "PUT", body, headers });
      expect(updated.status).toBe(200);
      expect(yield* json(updated)).toEqual({ data: { id: "1", name: "Grace" } });
      const deleted = yield* send(app, `${Path}/room/1`, { method: "DELETE" });
      expect(seen[1]).toEqual({ path: { hotel_id: 42, room_id: "1" } });
      expect(deleted.status).toBe(204);
      expect(deleted.body._tag).toBe("Empty");
      expect(yield* text(deleted)).toBe("");
    }),
  );

  const graph = inspectModuleGraph(Root, metadata.fork(), [], { deferInjected: true });
  const document = httpOpenApiAdapter.generate(graph, undefined);
  expect(document).toMatchObject({
    paths: {
      "/hotels/{hotel_id}/rooms": {
        get: {
          parameters: expect.arrayContaining([
            { name: "hotel_id", in: "path", required: true, schema: { type: "string" } },
            expect.objectContaining({
              name: "filter[role][]",
              in: "query",
              required: false,
              style: "form",
              explode: true,
              schema: { type: "array", items: { type: "string" } },
            }),
            expect.objectContaining({
              name: "page[index]",
              in: "query",
              required: false,
              schema: { type: "string" },
            }),
            expect.objectContaining({
              name: "page[size]",
              in: "query",
              required: false,
              schema: { type: "string" },
            }),
            expect.objectContaining({
              name: "sort",
              in: "query",
              required: false,
              schema: { type: "string" },
            }),
          ]),
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: {
                    properties: {
                      data: { type: "array", items: { properties: { id: { type: "string" } } } },
                      metadata: {
                        properties: { pageIndex: { type: "integer" }, orderBy: { type: "object" } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          requestBody: {
            content: {
              "application/json": { schema: { properties: { age: { type: "string" } } } },
            },
          },
          responses: {
            201: { content: { "application/json": { schema: { required: ["data"] } } } },
          },
        },
      },
      "/hotels/{hotel_id}/room/{room_id}": {
        put: {
          responses: {
            200: { content: { "application/json": { schema: { required: ["data"] } } } },
          },
        },
        delete: { responses: { 204: { description: "Response" } } },
      },
      "/hotels/{hotel_id}/rooms/{room_id}/bed/{bed_id}": { get: { operationId: "Read" } },
    },
  });
  expect(document).not.toHaveProperty([
    "paths",
    "/hotels/{hotel_id}/room/{room_id}",
    "delete",
    "responses",
    "204",
    "content",
  ]);
});

it("rejects duplicate parameter names across the entire resource chain", () => {
  const duplicate = Resource(Entity, { name: "hotel", parent: Bed });
  expect(() => ReadOne(duplicate)).toThrow('Conflicting resource path parameter "hotel_id"');
  expect(() => ReadMany(duplicate)).toThrow('Conflicting resource path parameter "hotel_id"');
});

it("requires names suitable for route parameters and defaults the plural to that name", () => {
  expect(Resource(Entity, { name: "person" }).plural).toBe("person");
  expect(() => Resource(Entity, "")).toThrow("HTTP parameter identifier");
  expect(() => Resource(Entity, { name: "person", plural: "/people" })).toThrow(
    "static URL segment",
  );
  const options: ResourceOptions<"optional", typeof Schema.FiniteFromString, undefined> = {
    name: "optional",
  };
  const optional = Resource(Entity, options);
  expectTypeOf<ReadOneContext<typeof optional>["payload"]["path"]["optional_id"]>().toEqualTypeOf<
    number | string
  >();
  expect(optional.idSchema).toBe(Schema.String);
});

it("isolates parallel totals and emits metadata only from the predefined query", async () => {
  const calls = vi.fn();
  const custom = Schema.Struct({ sort: Schema.String, page: Schema.FiniteFromString });
  const Custom = Resource(Entity, "custom");
  @ReadMany(Room, RoomQuery)
  class List {
    *handle({ payload }: ReadManyContext<typeof Room, typeof RoomQuery>) {
      calls(payload);
      yield* Effect.yieldNow;
      const index = payload.query.paging?.index;
      return Result.multiple([ada], index === 1 ? 0 : index === 2 ? 22 : undefined);
    }
  }
  @ReadMany(Custom, custom)
  class CustomList {
    handle({ payload }: ReadManyContext<typeof Custom, typeof custom>) {
      expect(payload.query).toEqual({ page: 10, sort: "-age" });
      return Result.multiple([ada], 999);
    }
  }
  @Module()
  @UseHttp({ handlers: [List, CustomList] })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const queries = [
        [
          "?page[index]=1&page[size]=5&sort=-age",
          { pageIndex: 1, pageSize: 5, total: 0, orderBy: { age: "DESC" } },
        ],
        [
          "?page[index]=2&page[size]=6&sort=name",
          { pageIndex: 2, pageSize: 6, total: 22, orderBy: { name: "ASC" } },
        ],
        ["?page[index]=3&page[size]=9", { pageIndex: 3, pageSize: 9 }],
        ["?sort=-age,name", { orderBy: { age: "DESC", name: "ASC" } }],
        ["?filter[role][]=editor", undefined],
      ] as const;
      yield* Effect.forEach(
        queries,
        ([query, metadata]) =>
          Effect.gen(function* () {
            const response = yield* send(app, `${Path}/rooms${query}`);
            expect(response.status).toBe(200);
            expect(yield* json(response)).toEqual({ data: [ada], ...(metadata && { metadata }) });
          }),
        { concurrency: "unbounded" },
      );
      const bad = [
        "page[index]=0&page[size]=10",
        "page[index]=1",
        "page[index]=1&page[size]=1.5",
        "filter[role][]=%E0%A4%A",
        "filter[role][]=%FF",
        "filter[role",
        "filter[__proto__][key]=value",
        "filter[a][b][c][d][e][f][g][h][i]=value",
        "filter[role]=a&filter[role][nested]=b",
        "sort=-age,,name",
        "sort=age&sort=name",
      ];
      for (const query of bad) {
        expect((yield* send(app, `${Path}/rooms?${query}`)).status, query).toBe(400);
      }
      expect(calls).toHaveBeenCalledTimes(queries.length);
      expect(yield* json(yield* send(app, "/custom?page=10&sort=-age"))).toEqual({ data: [ada] });
    }),
  );
});

it("keeps native streams intact and allows custom response declarations", async () => {
  const source = vi.fn(() => new TextEncoder().encode("stream"));
  const native = HttpServerResponse.stream(Stream.fromEffect(Effect.sync(source)), {
    status: 202,
    contentType: "text/plain",
    headers: { "x-native": "yes" },
  });
  const Native = Resource(Entity, "native");
  const Custom = Resource(Entity, "custom");
  const NoSchema = Resource(Entity, "raw");
  const Encoded = Resource(Schema.Struct({ id: Schema.FiniteFromString }), "encoded");
  const after = vi.fn();
  @Middleware()
  class Observe {
    @OnStage(HttpRequestLifecycle, "result", { priority: -100 })
    observe(context: HttpEventContext) {
      after(context.result);
    }

    @OnStage(HttpRequestLifecycle, "response", { priority: 100 })
    decorate(context: HttpEventContext) {
      if (HttpServerResponse.isHttpServerResponse(context.result)) {
        context.result = HttpServerResponse.setCookieUnsafe(
          HttpServerResponse.setHeader(context.result, "x-middleware", "yes"),
          "test",
          "preserved",
        );
      }
    }
  }
  @ReadOne(Native)
  class StreamItem {
    handle() {
      return native;
    }
  }
  @ReadOne(Custom, { response: false })
  @Response(202, Schema.Struct({ custom: Schema.Boolean }))
  class CustomItem {
    handle() {
      return { custom: true };
    }
  }
  @ReadOne(NoSchema, { response: false })
  class NoSchemaItem {
    handle() {
      return HttpServerResponse.text("native", { status: 206 });
    }
  }
  @ReadOne(Encoded)
  @UseMiddleware(Observe)
  class EncodedItem {
    handle() {
      return Result.single({ id: 42 });
    }
  }
  @Get("/ordinary")
  @Response(202, Entity)
  class Ordinary {
    handle() {
      return ada;
    }
  }
  @Module()
  @UseHttp({ handlers: [StreamItem, CustomItem, NoSchemaItem, EncodedItem, Ordinary] })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const response = yield* send(app, "/native/1");
      expect(response).toBe(native);
      expect(response.status).toBe(202);
      expect(response.headers["x-native"]).toBe("yes");
      expect(source).not.toHaveBeenCalled();
      expect(yield* text(response)).toBe("stream");
      expect(source).toHaveBeenCalledOnce();
      const custom = yield* send(app, "/custom/1");
      expect(custom.status).toBe(202);
      expect(yield* json(custom)).toEqual({ custom: true });
      expect((yield* send(app, "/raw/1")).status).toBe(206);
      const encoded = yield* send(app, "/encoded/1");
      expect(yield* json(encoded)).toEqual({ data: { id: "42" } });
      expect(encoded.headers["x-middleware"]).toBe("yes");
      expect(HttpServerResponse.toWeb(encoded).headers.get("set-cookie")).toContain(
        "test=preserved",
      );
      expect(HttpServerResponse.isHttpServerResponse(after.mock.calls[0]?.[0])).toBe(true);
      expect(yield* json(yield* send(app, "/ordinary"))).toEqual(ada);
    }),
  );
  expect(
    httpOpenApiAdapter.generate(inspectModuleGraph(Root, metadata.fork()), undefined),
  ).toMatchObject({
    paths: {
      "/custom/{custom_id}": {
        get: {
          responses: {
            202: {
              content: {
                "application/json": { schema: { properties: { custom: { type: "boolean" } } } },
              },
            },
          },
        },
      },
      "/raw/{raw_id}": { get: { responses: { default: { description: "Response" } } } },
      "/encoded/{encoded_id}": {
        get: {
          responses: {
            200: {
              content: {
                "application/json": {
                  schema: { properties: { data: { properties: { id: { type: "string" } } } } },
                },
              },
            },
          },
        },
      },
    },
  });
});

it("matches business failures only when explicitly registered, after the lifecycle unwinds", async () => {
  const calls: string[] = [];
  class Unexpected extends Data.TaggedError("Unexpected") {}
  const NoHandler = Resource(Entity, "unhandled");
  const Handled = Resource(Entity, { name: "handled", idSchema: Schema.FiniteFromString });
  @ReadOne(Handled)
  class Match {
    *handle({ payload }: ReadOneContext<typeof Handled>) {
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          calls.push("closed");
        }),
      );
      if (payload.path.handled_id === 1) {
        const error = new BusinessError({ code: "example", details: "Details" });
        Object.defineProperty(error, "code", {
          get() {
            calls.push("handled");
            return "example";
          },
        });
        return yield* error;
      }
      if (payload.path.handled_id === 2) {
        return yield* new BusinessError({ code: "brief" });
      }
      return yield* new Unexpected();
    }
  }
  @ReadOne(NoHandler)
  class Unmatched {
    handle() {
      throw new BusinessError({ code: "unhandled" });
    }
  }
  @OnError(Unexpected)
  class Ordinary {
    handle() {
      return HttpServerResponse.text("ordinary error", { status: 503 });
    }
  }
  @Module()
  @UseHttp({ handlers: [Match], errorHandlers: [BusinessErrorHandler, Ordinary] })
  class Feature {}
  @Module()
  @UseModule(Feature)
  @UseHttp({ handlers: [Unmatched] })
  class Root {}
  await withHttp(Root, (app) =>
    Effect.gen(function* () {
      const failure = yield* send(app, "/handled/1");
      expect(failure.status).toBe(422);
      expect(yield* json(failure)).toEqual({
        error: { name: "BusinessError", code: "example", details: "Details" },
      });
      expect(calls).toEqual(["closed", "handled"]);
      expect(yield* json(yield* send(app, "/handled/2"))).toEqual({
        error: { name: "BusinessError", code: "brief" },
      });
      const ordinary = yield* send(app, "/handled/3");
      expect(ordinary.status).toBe(503);
      expect(yield* text(ordinary)).toBe("ordinary error");
      expect((yield* send(app, "/handled/nope")).status).toBe(400);
      expect((yield* send(app, "/unhandled/1")).status).toBe(500);
    }),
  );
});
