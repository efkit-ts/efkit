import { Module, UseModule, createToken, serviceKey } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { OnError, UseEvents } from "@efkit/events";
import { Get, OnHttpError, UseHttp } from "@efkit/http";
import { BaseResponse } from "@efkit/schema";
import { Response } from "@efkit/schema/http";
import { createConfig, lintFromString } from "@redocly/openapi-core";
import { Schema } from "effect";
import { expect, it } from "vitest";
import { httpOpenApiGenerator } from "../src/generators/http-open-api.js";

type Response = { content?: Record<string, { schema: unknown }> };

function paths(graph: ReturnType<typeof inspectModuleGraph>, owner?: typeof graph.root) {
  const file = httpOpenApiGenerator.generate(graph, owner)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  return (
    file.document as { paths: Record<string, { get: { responses: Record<string, Response> } }> }
  ).paths;
}

function schema(response: Response | undefined) {
  return response?.content?.["application/json"]?.schema;
}

it("documents only each route owner's and root's registered error responses", () => {
  const localModel = Schema.Struct({ local: Schema.String });
  const rootModel = Schema.Struct({ root: Schema.Boolean });
  const otherModel = Schema.Struct({ other: Schema.String });
  @BaseResponse(422, localModel)
  @OnError(TypeError)
  class LocalError {
    handle() {}
  }
  @BaseResponse(503, rootModel)
  @OnHttpError(418)
  class RootError {
    handle() {}
  }
  @BaseResponse(409, otherModel)
  class OtherError {
    handle() {}
  }
  @BaseResponse(410, otherModel)
  class UnregisteredError {
    handle() {}
  }
  void UnregisteredError;
  @Get("/local")
  @Response(200, Schema.String)
  class LocalRoute {
    handle() {}
  }
  @Get("/other")
  class OtherRoute {
    handle() {}
  }
  @Get("/root")
  @Response(200, Schema.String)
  class RootRoute {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [LocalRoute], errorHandlers: [LocalError] })
  class Local {}
  @Module()
  @UseHttp({ handlers: [OtherRoute], errorHandlers: [OtherError] })
  class Other {}
  @Module()
  @UseModule(Local)
  @UseModule(Other)
  @UseEvents({ errorHandlers: [RootError] })
  @UseHttp({ handlers: [RootRoute] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const generated = paths(graph);
  expect(Object.keys(generated["/local"]!.get.responses).sort()).toEqual(["200", "422", "503"]);
  expect(schema(generated["/local"]!.get.responses["422"])).toMatchObject({
    properties: { local: { type: "string" } },
  });
  expect(schema(generated["/local"]!.get.responses["503"])).toMatchObject({
    properties: { root: { type: "boolean" } },
  });
  expect(Object.keys(generated["/other"]!.get.responses).sort()).toEqual(["409", "503", "default"]);
  expect(Object.keys(generated["/root"]!.get.responses).sort()).toEqual(["200", "503"]);
  expect(paths(graph, Local)).toEqual({ "/local": generated["/local"] });
});

it("combines colliding responses in route, local and root order without duplicating models", () => {
  const success = Schema.Struct({ success: Schema.String });
  const local = Schema.Struct({ local: Schema.String });
  const root = Schema.Struct({ root: Schema.String });
  @BaseResponse(200, local)
  class LocalError {
    handle() {}
  }
  @BaseResponse(200, local)
  class SameError {
    handle() {}
  }
  @BaseResponse(200, root)
  class RootError {
    handle() {}
  }
  @Get("/collision")
  @Response(200, success)
  class Route {
    handle() {}
  }
  @Module()
  @UseEvents({ errorHandlers: [SameError] })
  @UseHttp({ handlers: [Route], errorHandlers: [LocalError] })
  class Local {}
  @Module()
  @UseModule(Local)
  @UseEvents({ errorHandlers: [RootError] })
  class Root {}
  const responses = paths(inspectModuleGraph(Root, metadata.fork()))["/collision"]!.get.responses;
  expect(schema(responses["200"])).toEqual({
    anyOf: [
      expect.objectContaining({ properties: { success: { type: "string" } } }),
      expect.objectContaining({ properties: { local: { type: "string" } } }),
      expect.objectContaining({ properties: { root: { type: "string" } } }),
    ],
  });
});

it("keeps undeclared route responses unconstrained at declared error statuses", async () => {
  const error = Schema.Struct({ reason: Schema.String });
  @BaseResponse(200, error)
  @BaseResponse(422, error)
  class ErrorHandler {
    handle() {}
  }
  @Get("/unspecified")
  class Unspecified {
    handle() {}
  }
  @Get("/declared")
  @Response(201, Schema.String)
  class Declared {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [Unspecified, Declared], errorHandlers: [ErrorHandler] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const generated = paths(graph);
  const unspecified = generated["/unspecified"]!.get.responses;
  expect(unspecified["default"]).toEqual({ description: "Response" });
  for (const status of ["200", "422"]) {
    expect(schema(unspecified[status])).toEqual({
      anyOf: [{}, expect.objectContaining({ properties: { reason: { type: "string" } } })],
    });
    expect(unspecified[status]?.content?.["*/*"]).toEqual({ schema: {} });
  }
  const declared = generated["/declared"]!.get.responses;
  expect(declared).not.toHaveProperty("default");
  expect(schema(declared["201"])).toEqual({ type: "string" });
  expect(schema(declared["422"])).toMatchObject({
    properties: { reason: { type: "string" } },
  });
  expect(schema(declared["422"])).not.toHaveProperty("anyOf");
  expect(declared["422"]?.content).not.toHaveProperty("*/*");
  const file = httpOpenApiGenerator.generate(graph, undefined)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  const config = await createConfig({ extends: ["minimal"] });
  const problems = await lintFromString({ source: JSON.stringify(file.document), config });
  expect(problems.filter((problem) => problem.severity === "error")).toEqual([]);
});

it("skips deferred error registrations and never infers responses from matchers", () => {
  const Token = createToken<string>("deferred-errors");
  @BaseResponse(422, Schema.String)
  class DeferredError {
    handle() {}
  }
  @OnHttpError(418)
  class MatchOnly {
    handle() {}
  }
  @Get("/plain")
  class Route {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [Route], errorHandlers: [MatchOnly] })
  @UseEvents(function* () {
    yield* serviceKey(Token);
    return { errorHandlers: [DeferredError] };
  })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork(), [], { deferInjected: true });
  expect(graph.uses.some((use) => use.deferred)).toBe(true);
  expect(paths(graph)["/plain"]!.get.responses).toEqual({ default: { description: "Response" } });
});
