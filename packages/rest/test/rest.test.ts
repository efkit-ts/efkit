import type { HttpUse } from "@efkit/http";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { EventModule, Middleware, OnStage } from "@efkit/events";
import {
  HttpMiddlewareId,
  HttpModule,
  HttpPayloadMiddleware,
  HttpRequestLifecycle,
  registeredRoutes,
  UseHttp,
} from "@efkit/http";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import type {
  CreateContext,
  CreateResourceHandler,
  DeleteContext,
  DeleteResourceHandler,
  ReadContext,
  ReadOneContext,
  ReadOneResourceHandler,
  ReadResourceHandler,
  UpdateContext,
  UpdateResourceHandler,
} from "../src/index.js";
import {
  Create,
  CreateQueryPayload,
  Delete,
  Read,
  ReadOne,
  Resource,
  Update,
} from "../src/index.js";
import { queryParams } from "../src/middleware/query-params.js";
import { RestPayloadMiddleware } from "../src/middleware/rest-payload.js";

const Person = Schema.Struct({ id: Schema.String });
const Hotel = Resource(Person, { name: "hotel", plural: "hotels", id: Schema.FiniteFromString });
const Room = Resource(Person, { name: "room", plural: "rooms", parent: Hotel });
const Input = Schema.Struct({ label: Schema.String });
const Query = CreateQueryPayload(Schema.Struct({ role: Schema.Array(Schema.String) }));

class Sync implements ReadOneResourceHandler<typeof Room> {
  handle(context: ReadOneContext<typeof Room>) {
    const hotel: number = context.payload.path.hotel_id;
    const room: string = context.payload.path.room_id;
    // @ts-expect-error decoded hotel ID is not a string
    const _wrong: string = context.payload.path.hotel_id;
    // @ts-expect-error no other path parameter exists
    const _missing = context.payload.path.other_id;
    return { id: `${hotel}-${room}` };
  }
}
class PromiseHandler implements CreateResourceHandler<typeof Room, typeof Input> {
  async handle(context: CreateContext<typeof Room, typeof Input>) {
    const hotel: number = context.payload.path.hotel_id;
    return { id: `${hotel}-${context.payload.body.label}` };
  }
}
class EffectHandler implements UpdateResourceHandler<typeof Room, typeof Input> {
  handle(context: UpdateContext<typeof Room, typeof Input>) {
    const room: string = context.payload.path.room_id;
    return Effect.succeed({ id: `${room}-${context.payload.body.label}` });
  }
}
class GeneratorHandler implements DeleteResourceHandler<typeof Room> {
  *handle(context: DeleteContext<typeof Room>) {
    yield* Effect.void;
    return { id: context.payload.path.room_id };
  }
}
class ListHandler implements ReadResourceHandler<typeof Room, typeof Query> {
  handle(context: ReadContext<typeof Room, typeof Query>) {
    const hotel: number = context.payload.path.hotel_id;
    return { data: [{ id: `${hotel}` }], total: 1 };
  }
}
class WrongResult implements ReadOneResourceHandler<typeof Room> {
  // @ts-expect-error the result must match Person
  handle() {
    return { id: 1 };
  }
}
class WrongBody implements CreateResourceHandler<typeof Room, typeof Input> {
  handle(context: CreateContext<typeof Room, typeof Input>) {
    // @ts-expect-error custom body has no id
    return { id: context.payload.body.id };
  }
}
class WrongCreate implements CreateResourceHandler<typeof Room> {
  // @ts-expect-error create must return a Person
  handle() {
    return { id: 1 };
  }
}
class WrongUpdate implements UpdateResourceHandler<typeof Room> {
  // @ts-expect-error update must return a Person
  handle() {
    return Promise.resolve({ id: 1 });
  }
}
class WrongDelete implements DeleteResourceHandler<typeof Room> {
  // @ts-expect-error delete must return a Person
  handle() {
    return Effect.succeed({ id: 1 });
  }
}
class WrongList implements ReadResourceHandler<typeof Room> {
  // @ts-expect-error list entries must be Person values
  handle() {
    return { data: [{ id: 1 }], total: 1 };
  }
}
class MissingTotal implements ReadResourceHandler<typeof Room, typeof Query> {
  handle() {
    return [{ id: "1" }];
  }
}
class UnpagedList implements ReadResourceHandler<typeof Room> {
  handle(context: ReadContext<typeof Room>) {
    const query: undefined = context.payload.query;
    return [{ id: String(query ?? "1") }];
  }
}
const CustomQuery = Schema.Struct({ paging: Schema.String });
class CustomList implements ReadResourceHandler<typeof Room, typeof CustomQuery> {
  handle(context: ReadContext<typeof Room, typeof CustomQuery>) {
    return [{ id: context.payload.query.paging }];
  }
}

describe("REST declarations", () => {
  it("reuses body-only HTTP payload options for the prepared decoding plan", () => {
    @Create(Room, Input)
    class CreateRoom {
      handle() {}
    }
    @Update(Room, Input)
    class UpdateRoom {
      handle() {}
    }
    for (const handler of [CreateRoom, UpdateRoom]) {
      const registrations = EventModule.getMiddleware(handler);
      const http = registrations.find((entry) => entry.middleware === HttpPayloadMiddleware);
      const rest = registrations.find((entry) => entry.middleware === RestPayloadMiddleware);
      expect(http?.parameters).toEqual({ body: Input });
      expect((rest?.parameters as { body: unknown } | undefined)?.body).toBe(http?.parameters);
    }
  });

  it("allows module replacement of an app-wide payload slot on bodyless routes", async () => {
    @Middleware()
    class Original {
      @OnStage(HttpRequestLifecycle, "validate")
      validate() {}
    }
    @Middleware()
    class Replacement {
      @OnStage(HttpRequestLifecycle, "validate")
      validate() {}
    }
    @Read(Room, Query)
    class List {
      handle() {}
    }
    @ReadOne(Room)
    class Find {
      handle() {}
    }
    @Delete(Room)
    class Remove {
      handle() {}
    }
    @Module()
    @UseModule(
      EventModule.configure({
        handlers: [List, Find, Remove],
        lifecycle: HttpRequestLifecycle,
        middleware: [{ middleware: Replacement, id: HttpMiddlewareId.payload, replace: true }],
      }),
    )
    class Root {}
    await Effect.runPromise(
      createApplication(Root, {
        events: { middleware: [{ middleware: Original, id: HttpMiddlewareId.payload }] },
      }),
    );
  });

  it.each([Create, Update])("requires an Effect body schema for create and update", (decorate) => {
    // @ts-expect-error a body schema is required
    expect(() => decorate(Room)).toThrow("REST body must be an Effect schema");
    // @ts-expect-error options cannot replace the body schema
    expect(() => decorate(Room, { responses: false })).toThrow(
      "REST body must be an Effect schema",
    );
    // @ts-expect-error null is not a schema
    expect(() => decorate(Room, null)).toThrow("REST body must be an Effect schema");
    // @ts-expect-error body is no longer an option
    expect(() => decorate(Room, Input, { body: Input })).not.toThrow();
    expect(() => decorate(Room, Input, { responses: false })).not.toThrow();
  });

  it("uses singular and plural names and rejects conflicting or invalid parameter names", () => {
    const same = Resource(Person, "thing");
    const omitted = Resource(Person, { name: "unit" });
    @ReadOne(Room)
    class One {
      handle() {
        return { id: "1" };
      }
    }
    @Read(Room, Query)
    class Many {
      handle() {
        return [];
      }
    }
    @Create(same, Person)
    class New {
      handle() {
        return { id: "1" };
      }
    }
    @Update(omitted, Person)
    class Change {
      handle() {
        return { id: "1" };
      }
    }
    @Delete(same)
    class Remove {
      handle() {
        return { id: "1" };
      }
    }
    @Module()
    @UseHttp({ handlers: [One, Many, New, Change, Remove] })
    class Root {}
    const graph = inspectModuleGraph(Root, metadata.fork());
    const routes = registeredRoutes(
      graph.uses.filter((use): use is HttpUse => use.module === HttpModule),
      graph.metadata,
    ).map(({ method, path }) => `${method} ${path}`);
    expect(routes).toEqual(
      expect.arrayContaining([
        "GET /hotels/:hotel_id/room/:room_id",
        "GET /hotels/:hotel_id/rooms",
        "POST /thing",
        "PUT /unit/:unit_id",
        "DELETE /thing/:thing_id",
      ]),
    );
    expect(() => Resource(Person, { name: "hotel", parent: Hotel })).toThrow(/Conflicting/);
    expect(() => Resource(Person, "bad-name")).toThrow(/Invalid/);
    expect([
      Sync,
      PromiseHandler,
      EffectHandler,
      GeneratorHandler,
      ListHandler,
      WrongResult,
      WrongBody,
      WrongCreate,
      WrongUpdate,
      WrongDelete,
      WrongList,
      MissingTotal,
      UnpagedList,
      CustomList,
    ]).toHaveLength(14);
  });

  it("decodes filters, paging and sort and rejects malformed or overdeep query strings", () => {
    const codec = Schema.fromURLSearchParams(
      Schema.toCodecStringTree(Schema.toCodecArrayFromSingle(Query)),
    );
    const decode = Schema.decodeUnknownSync(codec);
    expect(
      decode(
        queryParams(
          "/?filter[role]=admin&filter[role]=editor&page[index]=1&page[size]=10&sort=-age,name",
          true,
        ),
      ),
    ).toEqual({
      filter: { role: ["admin", "editor"] },
      paging: { index: 1, size: 10 },
      sort: ["-age", "name"],
    });
    expect(decode(queryParams("/?filter[role]=admin", true))).toEqual({
      filter: { role: ["admin"] },
    });
    expect(() => decode(queryParams("/?page[index]=0&page[size]=10", true))).toThrow();
    expect(() => queryParams("/?filter%GG=x", true)).toThrow();
    expect(() => queryParams("/?filter[a=x", true)).toThrow();
    expect(() => queryParams("/?filter[a][b][c][d][e][f][g][h][i]=x", true)).toThrow();
    expect(() => queryParams("/?filter.a.b.c.d.e.f.g.h.i=x", true)).toThrow();
    expect(decode(queryParams("/?filter[role]=a?b", true))).toEqual({ filter: { role: ["a?b"] } });
    const transformed = CreateQueryPayload(Schema.Struct({ level: Schema.FiniteFromString }));
    const decodeTransformed = Schema.decodeUnknownSync(
      Schema.fromURLSearchParams(
        Schema.toCodecStringTree(Schema.toCodecArrayFromSingle(transformed)),
      ),
    );
    expect(decodeTransformed(queryParams("/?filter[level]=3", true))).toEqual({
      filter: { level: 3 },
    });
  });
});
