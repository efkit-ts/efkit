import { NodeServices } from "@effect/platform-node";
import { generateApiPaths } from "@efkit/client-fetch";
import { Module, createToken, serviceKey } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { UseMiddleware } from "@efkit/events";
import { Get, HttpMiddlewareId, HttpPayloadMiddleware, Post, UseHttp } from "@efkit/http";
import { Operation } from "@efkit/schema";
import { httpOpenApiGenerator } from "@efkit/schema/generators/documents";
import { Payload, Response } from "@efkit/schema/http";
import { createConfig, lintFromString } from "@redocly/openapi-core";
import { Effect, Schema } from "effect";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { writeFiles } from "../src/lib/write-files.js";

// `writeFiles` is an Effect over the platform's FileSystem and Path.
const write = (...args: Parameters<typeof writeFiles>) =>
  Effect.runPromise(Effect.provide(writeFiles(...args), NodeServices.layer));

it("emits declared routes, parameters, bodies and responses with their server prefix", async () => {
  const User = Schema.Struct({ name: Schema.String });
  @Get("/users/:id")
  @Operation({ summary: "Find a user" })
  @Payload({
    path: Schema.Struct({ id: Schema.String }),
    query: Schema.Struct({ page: Schema.optionalKey(Schema.String) }),
  })
  @Response(User)
  class Find {
    handle() {}
  }
  @Post("/users")
  @Payload({ body: User })
  @Response(User, { status: 201 })
  class Create {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [Find, Create] }, { server: { url: "/api" } })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  const file = httpOpenApiGenerator.generate(graph, undefined)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  const expected = JSON.parse(
    await readFile(new URL("./fixtures/http.openapi.json", import.meta.url), "utf8"),
  );
  expect(file.document).toEqual(expected);
  const directory = await mkdtemp(join(tmpdir(), "efkit-http-schema-"));
  const config = await createConfig({ extends: ["minimal"] });
  try {
    await write(directory, [file], "yaml");
    const yaml = await readFile(join(directory, "http.openapi.yaml"), "utf8");
    expect(parse(yaml)).toEqual(expected);
    await write(directory, [file], "json");
    expect(parse(yaml)).toEqual(
      JSON.parse(await readFile(join(directory, "http.openapi.json"), "utf8")),
    );
    const yamlProblems = await lintFromString({ source: yaml, config });
    expect(yamlProblems.filter((problem) => problem.severity === "error")).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  expect(file.document).toMatchObject({
    openapi: "3.1.0",
    info: { title: "Root", version: "1.0.0" },
    paths: {
      "/api/users/{id}": {
        get: {
          operationId: "Find",
          summary: "Find a user",
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "page", in: "query", required: false, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Response" } },
        },
      },
      "/api/users": {
        post: {
          operationId: "Create",
          requestBody: { required: true, content: { "application/json": {} } },
          responses: { "201": { description: "Response" } },
        },
      },
    },
  });
  expect(generateApiPaths(file.document)).toContain("export interface Paths");
  const problems = await lintFromString({ source: JSON.stringify(file.document), config });
  expect(problems.filter((problem) => problem.severity === "error")).toEqual([]);
});

it("merges declared operation metadata and keeps a declared operationId", () => {
  const User = Schema.Struct({ name: Schema.String });
  @Get("/users")
  @Operation({
    operationId: "listUsers",
    summary: "List users",
    description: "Returns every known user.",
    tags: ["users"],
    deprecated: true,
  })
  @Response(User)
  class List {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [List] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(httpOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      document: {
        paths: {
          "/users": {
            get: {
              operationId: "listUsers",
              summary: "List users",
              description: "Returns every known user.",
              tags: ["users"],
              deprecated: true,
            },
          },
        },
      },
    },
  ]);
});

it("skips HTTP registrations whose server options require DI", () => {
  const Port = createToken<string>("schema-http-port");
  @Get("/users")
  class List {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [List] }, function* () {
    return { server: { url: yield* serviceKey(Port) } };
  })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork(), [], { deferInjected: true });
  expect(graph.uses.some((use) => use.deferred)).toBe(true);
  expect(httpOpenApiGenerator.generate(graph, undefined)).toEqual([]);
});

it("includes payloads declared with the HTTP middleware directly", () => {
  @Get("/search")
  @UseMiddleware(
    HttpPayloadMiddleware,
    { query: Schema.Struct({ term: Schema.String }) },
    { id: HttpMiddlewareId.payload },
  )
  class Search {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [Search] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(httpOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      document: {
        paths: {
          "/search": {
            get: {
              parameters: [{ name: "term", in: "query", required: true }],
            },
          },
        },
      },
    },
  ]);
});
