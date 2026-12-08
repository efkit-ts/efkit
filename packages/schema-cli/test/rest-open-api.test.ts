import { Module, UseModule } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { OnError } from "@efkit/events";
import { Get, UseHttp } from "@efkit/http";
import {
  BusinessError,
  Create,
  CreateQueryPayload,
  Delete,
  Read,
  ReadOne,
  Resource,
  Update,
} from "@efkit/rest";
import { BaseResponse, Operation } from "@efkit/schema";
import { Response } from "@efkit/schema/http";
import { createConfig, lintFromString } from "@redocly/openapi-core";
import { Schema } from "effect";
import { expect, it } from "vitest";
import { httpOpenApiGenerator } from "../src/generators/http-open-api.js";

type JsonSchema = {
  type?: string;
  enum?: readonly unknown[];
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  items?: JsonSchema;
};

type OpenApiOperation = {
  operationId: string;
  parameters?: readonly {
    name: string;
    in: string;
    required: boolean;
    schema: JsonSchema;
    style?: string;
    explode?: boolean;
  }[];
  requestBody?: { content: { "application/json": { schema: JsonSchema } } };
  responses: Record<string, { content?: { "application/json": { schema: JsonSchema } } }>;
};

function document(root: Parameters<typeof inspectModuleGraph>[0]) {
  const graph = inspectModuleGraph(root, metadata.fork());
  const files = httpOpenApiGenerator.generate(graph, undefined);
  expect(files).toHaveLength(1);
  const file = files[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  return file.document as { paths: Record<string, Record<string, OpenApiOperation>> };
}

function response(operation: OpenApiOperation, status: number): JsonSchema {
  const schema = operation.responses[String(status)]?.content?.["application/json"]?.schema;
  if (!schema) {
    throw new Error(`Missing JSON response for ${status}`);
  }
  return schema;
}

const Person = Schema.Struct({ id: Schema.String, name: Schema.String });
const personSchema = {
  type: "object",
  properties: { id: { type: "string" }, name: { type: "string" } },
  required: expect.arrayContaining(["id", "name"]),
};
const businessErrorSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["error"] },
    error: {
      type: "object",
      properties: {
        name: { type: "string", enum: ["BusinessError"] },
        code: { type: "string" },
        details: { type: "string" },
      },
      required: expect.arrayContaining(["name", "code"]),
    },
  },
  required: expect.arrayContaining(["status", "error"]),
};

it("generates CRUD paths, statuses, bodies and default envelopes without starting the application", async () => {
  const people = Resource(Person, { name: "person", plural: "people" });
  const query = CreateQueryPayload(Schema.Struct({ role: Schema.Array(Schema.String) }));

  @Create(people, Person)
  class CreatePerson {
    handle() {
      throw new Error("Handler must not run");
    }
  }
  @Read(people, query)
  class ListPeople {
    handle() {
      throw new Error("Handler must not run");
    }
  }
  @ReadOne(people)
  class GetPerson {
    handle() {
      throw new Error("Handler must not run");
    }
  }
  @Update(people, Person)
  class UpdatePerson {
    handle() {
      throw new Error("Handler must not run");
    }
  }
  @Delete(people)
  class DeletePerson {
    handle() {
      throw new Error("Handler must not run");
    }
  }
  @Module()
  @UseHttp(
    { handlers: [CreatePerson, ListPeople, GetPerson, UpdatePerson, DeletePerson] },
    { server: { url: "/api" } },
  )
  class Root {
    onStartupInit() {
      throw new Error("Application must not start");
    }
  }

  const generated = document(Root);
  const paths = generated.paths;
  expect(Object.keys(paths).sort()).toEqual(["/api/people", "/api/person/{person_id}"]);
  const collection = paths["/api/people"]!;
  const individual = paths["/api/person/{person_id}"]!;
  expect(Object.keys(collection).sort()).toEqual(["get", "post"]);
  expect(Object.keys(individual).sort()).toEqual(["delete", "get", "put"]);
  const operations = [
    collection.post!,
    collection.get!,
    individual.get!,
    individual.put!,
    individual.delete!,
  ];
  for (const [index, operation] of operations.entries()) {
    const success = index === 0 ? 201 : 200;
    expect(Object.keys(operation.responses)).toEqual([String(success)]);
    expect(response(operation, success)).toMatchObject({
      type: "object",
      properties: {
        status: { type: "string", enum: ["ok"] },
        data: index === 1 ? { type: "array", items: personSchema } : personSchema,
      },
      required: expect.arrayContaining(["status", "data"]),
    });
  }
  for (const operation of [individual.get!, individual.put!, individual.delete!]) {
    expect(operation.parameters).toContainEqual({
      name: "person_id",
      in: "path",
      required: true,
      schema: { type: "string" },
    });
  }
  for (const operation of [collection.post!, individual.put!]) {
    expect(operation.requestBody?.content["application/json"].schema).toMatchObject(personSchema);
  }
  const listSchema = response(collection.get!, 200);
  expect(listSchema.properties?.metadata).toMatchObject({
    type: "object",
    properties: {
      pageIndex: { type: expect.stringMatching(/^(integer|number)$/) },
      pageSize: { type: expect.stringMatching(/^(integer|number)$/) },
      total: { type: expect.stringMatching(/^(integer|number)$/) },
    },
    required: expect.arrayContaining(["pageIndex", "pageSize", "total"]),
  });
  expect(listSchema.required).not.toContain("metadata");
  expect(collection.get!.parameters?.map((parameter) => parameter.name).sort()).toEqual([
    "filter",
    "page",
    "sort",
  ]);
  expect(collection.get!.parameters).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "filter",
        in: "query",
        required: false,
        style: "deepObject",
        explode: true,
      }),
      expect.objectContaining({
        name: "page",
        in: "query",
        required: false,
        style: "deepObject",
        explode: true,
      }),
      expect.objectContaining({
        name: "sort",
        in: "query",
        required: false,
        style: "form",
        explode: false,
      }),
    ]),
  );
  expect(
    collection.get!.parameters?.find((parameter) => parameter.name === "filter")?.schema,
  ).toMatchObject({
    type: "object",
    properties: { role: { type: "array", items: { type: "string" } } },
  });
  expect(
    collection.get!.parameters?.find((parameter) => parameter.name === "page")?.schema,
  ).toMatchObject({
    type: "object",
    properties: {
      index: { type: expect.stringMatching(/^(integer|number)$/) },
      size: { type: expect.stringMatching(/^(integer|number)$/) },
    },
    required: expect.arrayContaining(["index", "size"]),
  });
  expect(
    collection.get!.parameters?.find((parameter) => parameter.name === "sort")?.schema,
  ).toMatchObject({ type: "array", items: { type: "string" } });
  const config = await createConfig({ extends: ["minimal"] });
  const problems = await lintFromString({ source: JSON.stringify(generated), config });
  expect(problems.filter((problem) => problem.severity === "error")).toEqual([]);
});

it("documents a registered business error handler for default and custom REST responses", () => {
  const person = Resource(Person, "person");
  const errorModel = Schema.Struct({
    status: Schema.Literal("error"),
    error: Schema.Struct({
      name: Schema.Literal("BusinessError"),
      code: Schema.String,
      details: Schema.optionalKey(Schema.String),
    }),
  });
  @OnError(BusinessError)
  @BaseResponse(422, errorModel)
  class BusinessErrorHandler {
    handle() {}
  }
  @Read(person)
  class ListPeople {
    handle() {}
  }
  @ReadOne(person, { responses: false })
  @Response(202, Schema.Struct({ accepted: Schema.Boolean }))
  class GetPerson {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [ListPeople, GetPerson], errorHandlers: [BusinessErrorHandler] })
  class Root {}
  const paths = document(Root).paths;
  for (const [operation, status] of [
    [paths["/person"]!.get!, "200"],
    [paths["/person/{person_id}"]!.get!, "202"],
  ] as const) {
    expect(Object.keys(operation.responses).sort()).toEqual([status, "422"].sort());
    const error = response(operation, 422);
    expect(error).toMatchObject(businessErrorSchema);
    expect(error.properties?.error?.required).not.toContain("details");
  }
  expect(response(paths["/person/{person_id}"]!.get!, 202)).toMatchObject({
    properties: { accepted: { type: "boolean" } },
  });
});

it("describes the encoded representation of transformed REST output", () => {
  const person = Resource(Schema.Struct({ id: Schema.FiniteFromString }), "person");
  @ReadOne(person)
  class GetPerson {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [GetPerson] })
  class Root {}
  expect(
    response(document(Root).paths["/person/{person_id}"]!.get!, 200).properties?.data,
  ).toMatchObject({
    type: "object",
    properties: { id: { type: "string" } },
  });
});

it("describes string and omitted-plural names and each nested ID schema", () => {
  const hotel = Resource(Person, {
    name: "hotel",
    plural: "hotels",
    id: Schema.Literal("hotel-key"),
  });
  const room = Resource(Person, {
    name: "room",
    plural: "rooms",
    id: Schema.Literal("room-key"),
    parent: hotel,
  });
  const category = Resource(Person, "category");
  const tag = Resource(Person, { name: "tag" });
  const numeric = Resource(Person, { name: "number", id: Schema.FiniteFromString });
  @ReadOne(room)
  class GetRoom {
    handle() {}
  }
  @Read(room)
  class ListRooms {
    handle() {}
  }
  @ReadOne(category)
  class GetCategory {
    handle() {}
  }
  @Read(category)
  class ListCategories {
    handle() {}
  }
  @ReadOne(tag)
  class GetTag {
    handle() {}
  }
  @Read(tag)
  class ListTags {
    handle() {}
  }
  @ReadOne(numeric)
  class GetNumber {
    handle() {}
  }
  @Module()
  @UseHttp({
    handlers: [GetRoom, ListRooms, GetCategory, ListCategories, GetTag, ListTags, GetNumber],
  })
  class Root {}
  const paths = document(Root).paths;
  expect(Object.keys(paths).sort()).toEqual([
    "/category",
    "/category/{category_id}",
    "/hotels/{hotel_id}/room/{room_id}",
    "/hotels/{hotel_id}/rooms",
    "/number/{number_id}",
    "/tag",
    "/tag/{tag_id}",
  ]);
  expect(paths["/hotels/{hotel_id}/rooms"]!.get!.parameters).toEqual(
    expect.arrayContaining([
      {
        name: "hotel_id",
        in: "path",
        required: true,
        schema: { type: "string", enum: ["hotel-key"] },
      },
    ]),
  );
  expect(paths["/hotels/{hotel_id}/room/{room_id}"]!.get!.parameters).toEqual([
    {
      name: "hotel_id",
      in: "path",
      required: true,
      schema: { type: "string", enum: ["hotel-key"] },
    },
    { name: "room_id", in: "path", required: true, schema: { type: "string", enum: ["room-key"] } },
  ]);
  for (const name of ["category", "tag"]) {
    expect(paths[`/${name}/{${name}_id}`]!.get!.parameters).toContainEqual({
      name: `${name}_id`,
      in: "path",
      required: true,
      schema: { type: "string" },
    });
  }
  expect(paths["/number/{number_id}"]!.get!.parameters).toContainEqual({
    name: "number_id",
    in: "path",
    required: true,
    schema: { type: "string" },
  });
});

it("disambiguates implicit IDs across prefixed modules without changing explicit IDs", async () => {
  const person = Resource(Person, { name: "person", plural: "people" });
  function listHandler() {
    @Read(person)
    class List {
      handle() {}
    }
    return List;
  }
  const FirstList = listHandler();
  const SecondList = listHandler();
  @Get("/reserved")
  @Operation({ operationId: "List" })
  class ReserveName {
    handle() {}
  }
  @Get("/reserved-derived")
  @Operation({ operationId: "List_get_v1_people" })
  class ReserveDerived {
    handle() {}
  }
  @Get("/other")
  class Unrelated {
    handle() {}
  }
  @Get("/shadowed")
  class Shadowed {
    handle() {}
  }
  @Get("/shadow-reservation")
  @Operation({ operationId: "Shadowed" })
  class ReserveUniqueName {
    handle() {}
  }
  @ReadOne(person)
  @Operation({ operationId: "customPerson" })
  class GetPerson {
    handle() {}
  }
  @Module()
  @UseHttp(
    { handlers: [FirstList, ReserveName, ReserveDerived, Unrelated, Shadowed, ReserveUniqueName] },
    { server: { url: "/v1" } },
  )
  class First {}
  @Module()
  @UseHttp({ handlers: [SecondList, GetPerson] }, { server: { url: "/v2" } })
  class Second {}
  @Module()
  @UseModule(First)
  @UseModule(Second)
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const file = httpOpenApiGenerator.generate(graph, undefined)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  const paths = (file.document as { paths: Record<string, Record<string, OpenApiOperation>> })
    .paths;
  expect(paths["/v1/people"]!.get!.operationId).toBe("List_get_v1_people_2");
  expect(paths["/v2/people"]!.get!.operationId).toBe("List_get_v2_people");
  expect(paths["/v1/reserved"]!.get!.operationId).toBe("List");
  expect(paths["/v1/reserved-derived"]!.get!.operationId).toBe("List_get_v1_people");
  expect(paths["/v1/other"]!.get!.operationId).toBe("Unrelated");
  expect(paths["/v1/shadowed"]!.get!.operationId).toBe("Shadowed_get_v1_shadowed");
  expect(paths["/v1/shadow-reservation"]!.get!.operationId).toBe("Shadowed");
  expect(paths["/v2/person/{person_id}"]!.get!.operationId).toBe("customPerson");
  const operationIds = Object.values(paths).flatMap((path) =>
    Object.values(path).map((operation) => operation.operationId),
  );
  expect(new Set(operationIds).size).toBe(operationIds.length);
  const scoped = httpOpenApiGenerator.generate(graph, First)[0];
  if (scoped?.kind !== "document") {
    throw new Error("Missing scoped HTTP document");
  }
  const scopedPaths = (
    scoped.document as { paths: Record<string, Record<string, OpenApiOperation>> }
  ).paths;
  expect(scopedPaths["/v1/people"]!.get!.operationId).toBe(paths["/v1/people"]!.get!.operationId);
  const config = await createConfig({ extends: ["minimal"] });
  const problems = await lintFromString({ source: JSON.stringify(file.document), config });
  expect(problems.filter((problem) => problem.severity === "error")).toEqual([]);
});

it("generates application-declared responses without default envelopes", () => {
  const person = Resource(Person, "person");
  const custom = Schema.Struct({ accepted: Schema.Boolean });
  const conflict = Schema.Struct({ reason: Schema.String });
  @ReadOne(person, { responses: false })
  @Response(202, custom)
  @Response(409, conflict)
  class GetPerson {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [GetPerson] })
  class Root {}
  const operation = document(Root).paths["/person/{person_id}"]!.get!;
  expect(Object.keys(operation.responses)).toEqual(["202", "409"]);
  expect(response(operation, 202)).toMatchObject({
    type: "object",
    properties: { accepted: { type: "boolean" } },
    required: ["accepted"],
  });
  expect(response(operation, 409)).toMatchObject({
    type: "object",
    properties: { reason: { type: "string" } },
    required: ["reason"],
  });
});

it("uses custom body and query declarations without adding paging metadata to a custom query", () => {
  const person = Resource(Person, "person");
  const createBody = Schema.Struct({ name: Schema.String });
  const updateBody = Schema.Struct({ active: Schema.Boolean });
  const query = Schema.Struct({
    search: Schema.String,
    paging: Schema.optionalKey(Schema.String),
    filter: Schema.optionalKey(Schema.String),
    sort: Schema.optionalKey(Schema.String),
  });
  @Create(person, createBody)
  class CreatePerson {
    handle() {}
  }
  @Update(person, updateBody, { responses: false })
  @Response(202, Person)
  class UpdatePerson {
    handle() {}
  }
  @Read(person, query)
  class FindPeople {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [CreatePerson, UpdatePerson, FindPeople] })
  class Root {}
  const paths = document(Root).paths;
  for (const [operation, property, type] of [
    [paths["/person"]!.post!, "name", "string"],
    [paths["/person/{person_id}"]!.put!, "active", "boolean"],
  ] as const) {
    const schema = operation.requestBody?.content["application/json"].schema;
    expect(schema).toMatchObject({
      type: "object",
      properties: { [property]: { type } },
      required: [property],
    });
    expect(schema?.properties).not.toHaveProperty("id");
  }
  expect(Object.keys(paths["/person/{person_id}"]!.put!.responses)).toEqual(["202"]);
  const list = paths["/person"]!.get!;
  expect(list.parameters).toContainEqual({
    name: "search",
    in: "query",
    required: true,
    schema: { type: "string" },
  });
  for (const name of ["paging", "filter", "sort"]) {
    expect(list.parameters).toContainEqual({
      name,
      in: "query",
      required: false,
      schema: { type: "string" },
    });
  }
  expect(response(list, 200).properties).not.toHaveProperty("metadata");
});
