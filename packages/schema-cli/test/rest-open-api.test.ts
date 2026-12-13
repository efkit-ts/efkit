import type { ModuleClass } from "@efkit/core/contracts";
import { Module } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { UseHttp } from "@efkit/http";
import {
  Create,
  CreateQueryPayload,
  Delete,
  ReadMany,
  ReadOne,
  Resource,
  Result,
  Update,
} from "@efkit/rest";
import { httpOpenApiGenerator } from "@efkit/schema/generators/documents";
import { Response } from "@efkit/schema/http";
import { Schema } from "effect";
import { expect, it } from "vitest";

function generateDocument(root: ModuleClass) {
  const graph = inspectModuleGraph(root, metadata.fork());
  const [file] = httpOpenApiGenerator.generate(graph, undefined);
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  return file.document;
}

function jsonContent(schema: Record<string, unknown>) {
  return { content: { "application/json": { schema } } };
}

it("documents nested REST CRUD paths, query parameters, bodies and wire responses headlessly", () => {
  const Hotel = Resource(Schema.Struct({ id: Schema.Number }), {
    name: "hotel",
    plural: "hotels",
    idSchema: Schema.FiniteFromString,
  });
  const Room = Resource(Schema.Struct({ id: Schema.String, name: Schema.String }), {
    name: "room",
    plural: "rooms",
    parent: Hotel,
  });
  const Query = CreateQueryPayload(Schema.Struct({ role: Schema.Array(Schema.String) }));
  const Body = Schema.Struct({ name: Schema.String });
  const room = { id: "suite", name: "Suite" };

  @ReadMany(Room, Query)
  class ListRooms {
    handle() {
      return Result.multiple([room], 99);
    }
  }
  @ReadOne(Room)
  class GetRoom {
    handle() {
      return Result.single(room);
    }
  }
  @Create(Room, Body)
  class CreateRoom {
    handle() {
      return Result.single(room);
    }
  }
  @Update(Room, Body)
  class UpdateRoom {
    handle() {
      return Result.single(room);
    }
  }
  @Delete(Room)
  class DeleteRoom {
    handle() {
      return Result.empty();
    }
  }
  @Module()
  @UseHttp({ handlers: [ListRooms, GetRoom, CreateRoom, UpdateRoom, DeleteRoom] })
  class Root {}

  const document = generateDocument(Root);
  const collection = "/hotels/{hotel_id}/rooms";
  const individual = "/hotels/{hotel_id}/room/{room_id}";
  const hotelId = {
    name: "hotel_id",
    in: "path",
    required: true,
    schema: { type: "string" },
  };
  const roomId = { name: "room_id", in: "path", required: true, schema: { type: "string" } };
  const roomSchema = {
    type: "object",
    required: ["id", "name"],
    properties: { id: { type: "string" }, name: { type: "string" } },
  };
  const single = jsonContent({
    type: "object",
    required: ["data"],
    properties: { data: roomSchema },
  });
  const multiple = jsonContent({
    type: "object",
    required: ["data"],
    properties: {
      data: { type: "array", items: roomSchema },
      metadata: {
        type: "object",
        properties: {
          pageIndex: { type: "integer" },
          pageSize: { type: "integer" },
          total: { type: "integer" },
          orderBy: {
            type: "object",
            additionalProperties: { type: "string", enum: ["ASC", "DESC"] },
          },
        },
      },
    },
  });
  const requestBody = {
    required: true,
    ...jsonContent({
      type: "object",
      required: ["name"],
      properties: { name: { type: "string" } },
    }),
  };

  expect(document).toMatchObject({
    paths: {
      [collection]: {
        get: {
          parameters: [
            hotelId,
            {
              name: "filter",
              in: "query",
              required: false,
              style: "deepObject",
              explode: true,
              schema: {
                type: "object",
                properties: { role: { type: "array", items: { type: "string" } } },
              },
            },
            {
              name: "page",
              in: "query",
              required: false,
              style: "deepObject",
              explode: true,
              schema: {
                type: "object",
                required: ["index", "size"],
                properties: { index: { type: "string" }, size: { type: "string" } },
              },
            },
            { name: "sort", in: "query", required: false, schema: { type: "string" } },
          ],
          responses: { "200": multiple },
        },
        post: { parameters: [hotelId], requestBody, responses: { "201": single } },
      },
      [individual]: {
        get: { parameters: [hotelId, roomId], responses: { "200": single } },
        put: { parameters: [hotelId, roomId], requestBody, responses: { "200": single } },
        delete: { parameters: [hotelId, roomId] },
      },
    },
  });
  const listProperties = [
    "paths",
    collection,
    "get",
    "responses",
    "200",
    "content",
    "application/json",
    "schema",
    "properties",
  ];
  expect(document).not.toHaveProperty([...listProperties, "total"]);
  expect(document).not.toHaveProperty([...listProperties, "status"]);
  expect(document).not.toHaveProperty([...listProperties, "metadata", "properties", "filter"]);
  expect(document).toHaveProperty(["paths", individual, "delete", "responses"], {
    "204": { description: expect.any(String) },
  });
});

it("documents an explicit response when a REST handler opts out of the default envelope", () => {
  const Room = Resource(Schema.Struct({ id: Schema.String }), "room");
  const Receipt = Schema.Struct({ accepted: Schema.Boolean });

  @ReadOne(Room, { response: false })
  @Response(Receipt, { status: 202 })
  class GetRoom {
    handle() {
      return { accepted: true };
    }
  }
  @Module()
  @UseHttp({ handlers: [GetRoom] })
  class Root {}

  const document = generateDocument(Root);
  const path = "/room/{room_id}";
  expect(document).toMatchObject({
    paths: {
      [path]: {
        get: {
          parameters: [{ name: "room_id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "202": jsonContent({
              type: "object",
              required: ["accepted"],
              properties: { accepted: { type: "boolean" } },
            }),
          },
        },
      },
    },
  });
  expect(document).not.toHaveProperty(["paths", path, "get", "responses", "200"]);
});
