import type { EventErrorContext } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import { Module, UseModule } from "@efkit/core";
import {
  EventModule,
  EventPriority,
  Middleware,
  OnError,
  OnStage,
  UseMiddleware,
} from "@efkit/events";
import { HttpMiddlewareId, HttpRequestLifecycle, UseHttp } from "@efkit/http";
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

it("preserves module payload slots and handler replacements on bodyless REST routes", async () => {
  const calls: string[] = [];
  @Middleware()
  class Slot {
    @OnStage(HttpRequestLifecycle, "validate")
    validate() {
      calls.push("slot");
    }
  }
  @Middleware()
  class Replacement {
    @OnStage(HttpRequestLifecycle, "validate")
    validate() {
      calls.push("replacement");
    }
  }
  @Read(Room, Query)
  class List {
    handle({ payload }: ReadContext<typeof Room, typeof Query>) {
      return [{ id: String(payload.path.hotel_id), name: JSON.stringify(payload.query) }];
    }
  }
  @ReadOne(Room)
  @UseMiddleware(Replacement, undefined, { id: HttpMiddlewareId.payload, replace: true })
  class Find {
    handle({ payload }: ReadOneContext<typeof Room>) {
      return { id: String(payload.path.room_id), name: String(payload.path.hotel_id) };
    }
  }
  @Delete(Room)
  class Remove {
    handle({ payload }: ReadOneContext<typeof Room>) {
      return { id: String(payload.path.room_id), name: String(payload.path.hotel_id) };
    }
  }
  @Module()
  @UseHttp({
    handlers: [List, Find, Remove],
    middleware: [{ middleware: Slot, id: HttpMiddlewareId.payload }],
  })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const list = await fetch(`${url}/hotels/12/rooms?filter[role]=admin`);
    expect(await list.json()).toEqual({
      status: "ok",
      data: [{ id: "12", name: JSON.stringify({ filter: { role: ["admin"] } }) }],
    });
    const one = await fetch(`${url}/hotels/12/room/34`);
    expect(await one.json()).toEqual({ status: "ok", data: { id: "34", name: "12" } });
    const removed = await fetch(`${url}/hotels/12/room/34`, { method: "DELETE" });
    expect(await removed.json()).toEqual({ status: "ok", data: { id: "34", name: "12" } });
    expect(calls).toEqual(["slot", "replacement", "slot"]);
  });
});

it("serves CRUD, decoded IDs, query and envelopes on a real HTTP server", async () => {
  let called = 0;
  @Create(Room, Person)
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
  @Update(Room, Person)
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

it("prefers the route owner's registered error handler before root handlers", async () => {
  const normal = Resource(Person, "owned");
  const custom = Resource(Person, "ownedCustom");
  @ReadOne(normal)
  class Failure {
    handle() {
      throw new BusinessError("bad");
    }
  }
  @ReadOne(custom, { responses: false })
  class Custom {
    handle() {
      throw new BusinessError("bad");
    }
  }
  const calls: string[] = [];
  @OnError(BusinessError)
  class Local {
    handle() {
      calls.push("local");
      return HttpServerResponse.text("local", { status: 409 });
    }
  }
  @OnError(BusinessError)
  class Later {
    handle() {
      calls.push("later");
      return HttpServerResponse.empty({ status: 410 });
    }
  }
  @OnError(BusinessError)
  class RootHandler {
    handle() {
      calls.push("root");
      return HttpServerResponse.empty({ status: 411 });
    }
  }
  @Module()
  @UseHttp({ handlers: [Failure, Custom], errorHandlers: [Local, Later] })
  class Owner {}
  @Module()
  @UseModule(Owner)
  @UseModule(EventModule.configure({ errorHandlers: [RootHandler] }))
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    for (const path of ["/owned/1", "/ownedCustom/1"]) {
      const response = await fetch(url + path);
      expect(response.status).toBe(409);
      expect(await response.text()).toBe("local");
    }
    expect(calls).toEqual(["local", "local"]);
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
  @Create(number, model)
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

it("runs result hooks around REST encoding in their established order", async () => {
  const model = Schema.Struct({ id: Schema.FiniteFromString, name: Schema.String });
  const resource = Resource(model, "ordered");
  const calls: string[] = [];
  @Middleware()
  class HandlerResult {
    @OnStage(HttpRequestLifecycle, "result", { priority: 1 })
    update(context: HttpEventContext) {
      calls.push("handler");
      context.result = { ...(context.result as typeof model.Type), name: "handler" };
    }
  }
  @Middleware()
  class ModuleResult {
    @OnStage(HttpRequestLifecycle, "result")
    update(context: HttpEventContext) {
      calls.push("module");
      expect(context.result).toEqual({ id: 12, name: "handler" });
      context.result = { ...(context.result as typeof model.Type), name: "module" };
    }

    @OnStage(HttpRequestLifecycle, "result", { priority: EventPriority.LAST })
    inspect(context: HttpEventContext) {
      calls.push("response");
      expect(HttpServerResponse.isHttpServerResponse(context.result)).toBe(true);
    }
  }
  @ReadOne(resource)
  @UseMiddleware(HandlerResult)
  class Find {
    handle() {
      return { id: 12, name: "initial" };
    }
  }
  @Module()
  @UseHttp({ handlers: [Find], middleware: [ModuleResult] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const response = await fetch(`${url}/ordered/1`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", data: { id: "12", name: "module" } });
    expect(calls).toEqual(["handler", "module", "response"]);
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
  @Create(room, Person)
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

it("decodes custom bodies and list queries before publishing a complete payload", async () => {
  const hotel = Resource(Person, { name: "hotel", plural: "hotels", id: Schema.FiniteFromString });
  const room = Resource(Person, {
    name: "room",
    plural: "rooms",
    id: Schema.FiniteFromString,
    parent: hotel,
  });
  const createBody = Schema.Struct({ count: Schema.FiniteFromString });
  const updateBody = Schema.Struct({ quantity: Schema.FiniteFromString });
  const suite = Resource(Person, { name: "suite", plural: "suites", parent: hotel });
  const query = CreateQueryPayload(Schema.Struct({ level: Schema.FiniteFromString }));
  const contexts: HttpEventContext[] = [];
  @Middleware()
  class Capture {
    @OnStage(HttpRequestLifecycle, "guard")
    capture(context: HttpEventContext) {
      contexts.push(context);
    }
  }
  @Create(room, createBody)
  class CreateRoom {
    handle({ payload }: { payload: { path: { hotel_id: number }; body: typeof createBody.Type } }) {
      return { id: String(payload.path.hotel_id), name: String(payload.body.count) };
    }
  }
  @Create(suite, createBody, { responses: false })
  @Response(202, Person)
  class CreateSuite {
    handle({ payload }: { payload: { path: { hotel_id: number }; body: typeof createBody.Type } }) {
      return { id: String(payload.path.hotel_id), name: String(payload.body.count) };
    }
  }
  @Update(room, updateBody, { responses: false })
  class UpdateRoom {
    handle({ payload }: { payload: { path: { room_id: number }; body: typeof updateBody.Type } }) {
      return HttpServerResponse.jsonUnsafe(
        { id: payload.path.room_id, quantity: payload.body.quantity },
        { status: 202 },
      );
    }
  }
  @Read(room, query, { responses: false })
  class ListRooms {
    handle({ payload }: ReadContext<typeof room, typeof query>) {
      return HttpServerResponse.jsonUnsafe(payload);
    }
  }
  @Module()
  @UseHttp({ handlers: [CreateRoom, CreateSuite, UpdateRoom, ListRooms], middleware: [Capture] })
  class Root extends ServerTest {}
  await ServerTest.withServer(Root, async (url) => {
    const send = (path: string, method: string, body: object) =>
      fetch(url + path, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const badBody = await send("/hotels/2/rooms", "POST", { count: "bad" });
    expect(badBody.status).toBe(400);
    expect(contexts.at(-1)?.payload).toBeUndefined();
    const badPath = await send("/hotels/bad/room/3", "PUT", { quantity: "5" });
    expect(badPath.status).toBe(400);
    expect(contexts.at(-1)?.payload).toBeUndefined();
    const created = await send("/hotels/2/rooms", "POST", { count: "5" });
    expect(created.status).toBe(201);
    expect(await created.json()).toEqual({ status: "ok", data: { id: "2", name: "5" } });
    expect(contexts.at(-1)?.payload).toEqual({ path: { hotel_id: 2 }, body: { count: 5 } });
    const suiteResponse = await send("/hotels/2/suites", "POST", { count: "8" });
    expect(suiteResponse.status).toBe(202);
    expect(await suiteResponse.json()).toEqual({ id: "2", name: "8" });
    const updated = await send("/hotels/2/room/3", "PUT", { quantity: "6" });
    expect(updated.status).toBe(202);
    expect(await updated.json()).toEqual({ id: 3, quantity: 6 });
    expect(contexts.at(-1)?.payload).toEqual({
      path: { hotel_id: 2, room_id: 3 },
      body: { quantity: 6 },
    });
    const badQuery = await fetch(`${url}/hotels/2/rooms?filter[level]=bad`);
    expect(badQuery.status).toBe(400);
    expect(contexts.at(-1)?.payload).toBeUndefined();
    const list = await fetch(`${url}/hotels/2/rooms?filter[level]=7`);
    expect(await list.json()).toEqual({ path: { hotel_id: 2 }, query: { filter: { level: 7 } } });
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
