import { generateApiPaths } from "@efkit/client-fetch";
import { Module, createToken, serviceKey } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { Get, Post, UseHttp } from "@efkit/http";
import { Operation } from "@efkit/schema";
import { Payload, Response } from "@efkit/schema/http";
import { createConfig, lintFromString } from "@redocly/openapi-core";
import { Schema } from "effect";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { httpOpenApiGenerator } from "../src/generators/http-open-api.js";
import { writeFiles } from "../src/lib/write-files.js";

it("emits declared routes, parameters, bodies and responses with their server prefix", async () => {
  const User = Schema.Struct({ name: Schema.String });
  @Get("/users/:id")
  @Operation({ summary: "Find a user" })
  @Payload({
    path: Schema.Struct({ id: Schema.String }),
    query: Schema.Struct({ page: Schema.optionalKey(Schema.String) }),
  })
  @Response(200, User)
  class Find {
    handle() {}
  }
  @Post("/users")
  @Payload({ body: User })
  @Response(201, User)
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
    await writeFiles(directory, [file], "yaml");
    const yaml = await readFile(join(directory, "http.openapi.yaml"), "utf8");
    expect(parse(yaml)).toEqual(expected);
    await writeFiles(directory, [file], "json");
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
  @Response(200, User)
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

it("applies query field serialization annotations without changing path and header parameters", () => {
  const query = Schema.Struct({
    filter: Schema.optionalKey(Schema.Struct({ role: Schema.String })).annotateKey({
      style: "deepObject",
      explode: true,
    }),
    sort: Schema.optionalKey(Schema.Array(Schema.String)).annotateKey({
      style: "form",
      explode: false,
    }),
    space: Schema.Array(Schema.String).annotateKey({ style: "spaceDelimited" }),
    pipe: Schema.Array(Schema.String).annotateKey({ style: "pipeDelimited" }),
    defaulted: Schema.String.annotateKey({ explode: false }),
    invalid: Schema.String.annotateKey({ style: "invalid", explode: "invalid" }),
    search: Schema.String,
  }).annotate({ identifier: "QueryParameters" });
  const other = Schema.Struct({
    id: Schema.String.annotateKey({ style: "form", explode: false }),
  });
  @Get("/items/:id")
  @Payload({ path: other, query, header: other })
  class Find {
    handle() {}
  }
  @Module()
  @UseHttp({ handlers: [Find] })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(httpOpenApiGenerator.generate(graph, undefined)).toMatchObject([
    {
      kind: "document",
      document: {
        paths: {
          "/items/{id}": {
            get: {
              parameters: [
                { name: "id", in: "path", required: true, schema: { type: "string" } },
                {
                  name: "filter",
                  in: "query",
                  required: false,
                  style: "deepObject",
                  explode: true,
                },
                { name: "sort", in: "query", required: false, style: "form", explode: false },
                { name: "space", in: "query", required: true, style: "spaceDelimited" },
                { name: "pipe", in: "query", required: true, style: "pipeDelimited" },
                { name: "defaulted", in: "query", required: true, explode: false },
                { name: "invalid", in: "query", required: true, schema: { type: "string" } },
                { name: "search", in: "query", required: true, schema: { type: "string" } },
                { name: "id", in: "header", required: true, schema: { type: "string" } },
              ],
            },
          },
        },
      },
    },
  ]);
  const file = httpOpenApiGenerator.generate(graph, undefined)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing HTTP document");
  }
  const document = file.document as { paths: Record<string, { get: { parameters: object[] } }> };
  expect(document.paths["/items/{id}"]!.get.parameters[0]).not.toHaveProperty("style");
  expect(document.paths["/items/{id}"]!.get.parameters[6]).not.toHaveProperty("style");
  expect(document.paths["/items/{id}"]!.get.parameters[6]).not.toHaveProperty("explode");
  expect(document.paths["/items/{id}"]!.get.parameters[8]).not.toHaveProperty("explode");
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
