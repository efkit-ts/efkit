import type { EventErrorContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { Module } from "@efkit/core";
import { EventPriority, Middleware, OnError, OnStage } from "@efkit/events";
import { HttpRequestLifecycle, UseHttp } from "@efkit/http";
import { Response } from "@efkit/schema/http";
import { Effect, Schema } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import { expect, it } from "vitest";
import type { ReadContext, ReadOneContext, ReadOneResourceHandler } from "../src/index.js";
import {
  BusinessError,
  Create,
  CreateQueryPayload,
  Delete,
  Read,
  ReadOne,
  Resource,
  Update,
} from "../src/index.js";
import { ServerTest } from "./server.test-helper.js";

const Person = Schema.Struct({ id: Schema.String, name: Schema.String });
const Hotel = Resource(Person, { name: "hotel", plural: "hotels", id: Schema.FiniteFromString });
const Room = Resource(Person, {
  name: "room",
  plural: "rooms",
  id: Schema.FiniteFromString,
  parent: Hotel,
});
const Query = CreateQueryPayload(Schema.Struct({ role: Schema.Array(Schema.String) }));
const item = { id: "1", name: "Ada" };

it("serves CRUD, decoded IDs, query and envelopes on a real HTTP server", async () => {
  let called = 0;
  @Create(Room)
  class CreateRoom {
    handle({ payload }: { payload: { body: typeof Person.Type } }) {
      return payload.body;
    }
  }
  @ReadOne(Room)
  class FindRoom implements ReadOneResourceHandler<typeof Room> {
    handle({ payload }: ReadOneContext<typeof Room>) {
      called++;
      return { id: String(payload.path.room_id), name: String(payload.path.hotel_id) };
    }
  }
  @Read(Room, Query)
  class ListRooms {
    handle({ payload }: ReadContext<typeof Room, typeof Query>) {
      return {
        data: [{ id: String(payload.path.hotel_id), name: JSON.stringify(payload.query) }],
        total: 0,
      };
    }
  }
  @Update(Room)
  class UpdateRoom {
    handle() {
      return item;
    }
  }
  @Delete(Room)
  class DeleteRoom {
    handle() {
      return item;
    }
  }
  @Module()
  @UseHttp({ handlers: [CreateRoom, FindRoom, ListRooms, UpdateRoom, DeleteRoom] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const request = async (path: string, method = "GET", body?: unknown) => {
      const response = await fetch(url + path, {
        method,
        ...(body
          ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
          : {}),
      });
      return { status: response.status, text: await response.text() };
    };
    const one = await request("/hotels/12/room/34");
    expect(one.status).toBe(200);
    expect(JSON.parse(one.text)).toEqual({ status: "ok", data: { id: "34", name: "12" } });
    expect((await request("/hotels/no/room/34")).status).toBe(400);
    expect((await request("/hotels/12/room/no")).status).toBe(400);
    expect(called).toBe(1);
    const list = await request(
      "/hotels/12/rooms?filter[role]=admin&filter[role]=editor&page[index]=1&page[size]=10&sort=-age,name",
    );
    expect(list.status).toBe(200);
    const data = JSON.parse(list.text);
    expect(data.metadata).toEqual({ pageIndex: 1, pageSize: 10, total: 0 });
    expect(JSON.parse(data.data[0].name)).toEqual({
      filter: { role: ["admin", "editor"] },
      paging: { index: 1, size: 10 },
      sort: ["-age", "name"],
    });
    expect(JSON.parse((await request("/hotels/12/rooms")).text)).not.toHaveProperty("metadata");
    for (const query of [
      "page[index]=0&page[size]=10",
      "page[index]=x&page[size]=10",
      "filter%GG=x",
      "filter[a][b][c][d][e][f][g][h][i]=x",
      "filter[a=x",
    ]) {
      expect((await request(`/hotels/12/rooms?${query}`)).status).toBe(400);
    }
    const created = await request("/hotels/12/rooms", "POST", item);
    expect(created.status).toBe(201);
    expect(JSON.parse(created.text)).toEqual({ status: "ok", data: item });
    for (const method of ["PUT", "DELETE"]) {
      const result = await request(
        "/hotels/12/room/34",
        method,
        method === "PUT" ? item : undefined,
      );
      expect(result.status).toBe(200);
      expect(JSON.parse(result.text)).toEqual({ status: "ok", data: item });
    }
  });
});

it("uses registered error handlers before route-specific business error fallbacks", async () => {
  const normal = Resource(Person, "normal");
  const custom = Resource(Person, "custom");
  @ReadOne(normal)
  class Failure {
    handle() {
      throw new BusinessError("bad", "details");
    }
  }
  @ReadOne(custom, { responses: false })
  @Response(200, Person)
  class Custom {
    handle() {
      throw new BusinessError("bad", "details");
    }
  }
  @Middleware()
  class Header {
    @OnStage(HttpRequestLifecycle, "request", { priority: EventPriority.FIRST })
    prepare() {
      return HttpEffect.appendPreResponseHandler((_request, response) =>
        Effect.succeed(
          HttpServerResponse.setCookieUnsafe(
            HttpServerResponse.setHeader(response, "x-test", "present"),
            "test",
            "present",
          ),
        ),
      );
    }
  }
  @Module()
  @UseHttp({ handlers: [Failure, Custom], middleware: [Header] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const response = await fetch(`${url}/normal/1`);
    expect(response.status).toBe(422);
    expect(response.headers.get("x-test")).toBe("present");
    expect(response.headers.get("set-cookie")).toContain("test=present");
    expect(await response.json()).toEqual({
      status: "error",
      error: { name: "BusinessError", code: "bad", details: "details" },
    });
    const customResponse = await fetch(`${url}/custom/1`);
    expect(customResponse.status).toBe(500);
    expect(await customResponse.text()).toBe("");
    const parallel = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        fetch(`${url}/${index % 2 ? "custom" : "normal"}/1`),
      ),
    );
    expect(parallel.map((entry) => entry.status)).toEqual(
      Array.from({ length: 20 }, (_, index) => (index % 2 ? 500 : 422)),
    );
  });
  let captured: unknown;
  @OnError(BusinessError)
  class Reporter {
    handle(context: EventErrorContext) {
      captured = context.input;
      return HttpServerResponse.text("overridden", { status: 409 });
    }
  }
  @Module()
  @UseHttp({ handlers: [Failure, Custom], errorHandlers: [Reporter] })
  class WithReporter extends ServerTest {}
  await ServerTest.withServer(WithReporter, async (url) => {
    for (const path of ["/normal/1", "/custom/1"]) {
      const response = await fetch(url + path);
      expect(response.status).toBe(409);
      expect(await response.text()).toBe("overridden");
      expect(captured).toBeInstanceOf(BusinessError);
    }
  });
  @OnError(BusinessError)
  class VoidReporter {
    handle(context: EventErrorContext) {
      captured = context.input;
    }
  }
  @Module()
  @UseHttp({ handlers: [Failure, Custom], errorHandlers: [VoidReporter] })
  class WithVoidReporter extends ServerTest {}
  await ServerTest.withServer(WithVoidReporter, async (url) => {
    const normalResponse = await fetch(`${url}/normal/1`);
    expect(normalResponse.status).toBe(422);
    expect(captured).toBeInstanceOf(BusinessError);
    const customResponse = await fetch(`${url}/custom/1`);
    expect(customResponse.status).toBe(500);
    expect(captured).toBeInstanceOf(BusinessError);
  });
});

it("preserves schema failures for registered error handlers and supports custom queries", async () => {
  const people = Resource(Person, {
    name: "person",
    plural: "people",
    id: Schema.FiniteFromString,
  });

  const customQuery = Schema.Struct({ paging: Schema.String, sort: Schema.String });
  @Read(people, customQuery)
  class List {
    handle({ payload }: ReadContext<typeof people, typeof customQuery>) {
      return [{ id: payload.query.paging, name: payload.query.sort }];
    }
  }
  @ReadOne(people)
  class Find {
    handle() {
      return item;
    }
  }
  let observed: unknown;
  @OnError(Schema.SchemaError)
  class Validation {
    handle(context: EventErrorContext) {
      observed = context.input;
      return HttpServerResponse.text("invalid", { status: 418 });
    }
  }
  @Module()
  @UseHttp({ handlers: [List, Find], errorHandlers: [Validation] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const invalid = await fetch(`${url}/person/not-a-number`);
    expect(invalid.status).toBe(418);
    expect(Schema.isSchemaError(observed)).toBe(true);
    const result = await fetch(`${url}/people?paging=raw&sort=a,b`);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ status: "ok", data: [{ id: "raw", name: "a,b" }] });
  });
});

it("accepts an unpaged array but requires a total when paging is requested", async () => {
  const people = Resource(Person, { name: "person", plural: "people" });
  @Read(people, Query)
  class List {
    handle() {
      return [item];
    }
  }
  @Module()
  @UseHttp({ handlers: [List] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const unpaged = await fetch(`${url}/people`);
    expect(unpaged.status).toBe(200);
    expect(await unpaged.json()).toEqual({ status: "ok", data: [item] });
    const paged = await fetch(`${url}/people?page[index]=1&page[size]=10`);
    expect(paged.status).toBe(500);
  });
});

it("encodes transformed output and rejects native responses unless custom mode is enabled", async () => {
  const model = Schema.Struct({ id: Schema.FiniteFromString });
  const number = Resource(model, { name: "number", plural: "numbers" });
  const custom = Resource(model, "customNumber");
  @ReadOne(number)
  class Find {
    handle() {
      return { id: 12 };
    }
  }
  @Create(number)
  class BadCreate {
    handle() {
      return HttpServerResponse.text("not enveloped", { status: 202 });
    }
  }
  @ReadOne(custom, { responses: false })
  class Custom {
    handle() {
      return HttpServerResponse.text("custom", { status: 202 });
    }
  }
  @Module()
  @UseHttp({ handlers: [Find, BadCreate, Custom] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const response = await fetch(`${url}/number/1`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", data: { id: "12" } });
    const invalid = await fetch(`${url}/numbers`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "1" }),
    });

    expect(invalid.status).toBe(500);
    const overridden = await fetch(`${url}/customNumber/1`);
    expect(overridden.status).toBe(202);
    expect(await overridden.text()).toBe("custom");
  });
});

it("publishes payload only after all inputs validate and runs result hooks before encoding", async () => {
  const hotel = Resource(Person, { name: "hotel", plural: "hotels", id: Schema.FiniteFromString });
  const room = Resource(Person, { name: "room", plural: "rooms", parent: hotel });
  let validatedPayloads = 0;
  @Middleware()
  class Inspect {
    @OnStage(HttpRequestLifecycle, "validate", { priority: -0.5 })
    validate(context: HttpEventContext) {
      expect(context.payload).toEqual({ path: { hotel_id: 1 }, body: item });
      validatedPayloads++;
    }

    @OnStage(HttpRequestLifecycle, "result")
    redact(context: HttpEventContext) {
      const value = context.result as { id: string; name: string };
      context.result = { ...value, name: "redacted" };
    }
  }
  @Create(room)
  class CreateRoom {
    handle() {
      return item;
    }
  }
  @Module()
  @UseHttp({ handlers: [CreateRoom], middleware: [Inspect] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const request = (path: string) =>
      fetch(url + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(item),
      });
    const invalid = await request("/hotels/not-a-number/rooms");
    expect(invalid.status).toBe(400);
    expect(validatedPayloads).toBe(0);
    const valid = await request("/hotels/1/rooms");
    expect(valid.status).toBe(201);
    expect(await valid.json()).toEqual({ status: "ok", data: { id: "1", name: "redacted" } });
    expect(validatedPayloads).toBe(1);
  });
});

it("keeps business fallback route-specific when request middleware fails", async () => {
  const normal = Resource(Person, "earlyNormal");
  const custom = Resource(Person, "earlyCustom");
  @ReadOne(normal)
  class Normal {
    handle() {
      return item;
    }
  }
  @ReadOne(custom, { responses: false })
  class Custom {
    handle() {
      return item;
    }
  }
  @Middleware()
  class FailEarly {
    @OnStage(HttpRequestLifecycle, "request")
    fail() {
      throw new BusinessError("early");
    }
  }
  @Module()
  @UseHttp({ handlers: [Normal, Custom], middleware: [FailEarly] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const first = await fetch(`${url}/earlyNormal/1`);
    expect(first.status).toBe(422);
    expect(await first.json()).toEqual({
      status: "error",
      error: { name: "BusinessError", code: "early" },
    });
    const second = await fetch(`${url}/earlyCustom/1`);
    expect(second.status).toBe(500);
  });
});
