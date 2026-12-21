import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateApiPaths } from "../src/infrastructure/schemas/services/openapi-paths.service.js";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("generateApiPaths", () => {
  it("writes the committed fixture from the spec (regenerate test/fixtures/generated/orders.ts if this fails)", () => {
    expect(generateApiPaths(JSON.parse(read("./fixtures/orders.openapi.json")))).toBe(
      read("./fixtures/generated/orders.ts"),
    );
  });

  it("prints schemas: refs, enums, unions, nullable, additional properties, arrays and quoted keys", () => {
    const output = generateApiPaths({
      openapi: "3.1.0",
      paths: {},
      components: {
        schemas: {
          "Order-Line": {
            type: "object",
            required: ["kind"],
            properties: {
              kind: { enum: ["a", "b"] },
              note: { type: ["string", "null"] },
              legacy: { type: "string", nullable: true },
              "x-extra": { type: "integer" },
              tags: { type: "array", items: { oneOf: [{ type: "string" }, { type: "number" }] } },
              pair: { type: "array", prefixItems: [{ type: "string" }, { type: "number" }] },
              meta: { type: "object", additionalProperties: { type: "boolean" } },
              any: {},
              both: {
                allOf: [
                  { $ref: "#/components/schemas/Order-Line" },
                  { type: "object", properties: { id: { type: "string" } } },
                ],
              },
            },
          },
        },
      },
    });
    expect(output).toContain("export type Order_Line = {");
    expect(output).toContain('kind: "a" | "b";');
    expect(output).toContain("note?: string | null;");
    expect(output).toContain("legacy?: string | null;");
    expect(output).toContain('"x-extra"?: number;');
    expect(output).toContain("tags?: (string | number)[];");
    expect(output).toContain("pair?: [string, number];");
    expect(output).toContain("[name: string]: boolean;");
    expect(output).toContain("any?: unknown;");
    expect(output).toContain("both?: Order_Line & {");
  });

  it("resolves parameter, body and response refs, lets an operation override a path parameter, and skips what it cannot type", () => {
    const output = generateApiPaths({
      openapi: "3.0.3",
      paths: {
        "/items/{id}": {
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { $ref: "#/components/parameters/Page" },
          ],
          put: {
            summary: "Replace an item",
            parameters: [{ name: "page", in: "query", required: true, schema: { type: "string" } }],
            requestBody: { $ref: "#/components/requestBodies/Item" },
            responses: {
              default: { $ref: "#/components/responses/Failure" },
              "200": {
                description: "ok",
                content: { "text/plain": { schema: { type: "string" } } },
              },
            },
          },
          options: { responses: {} },
        },
        "/upload": {
          post: {
            requestBody: { content: { "multipart/form-data": { schema: { type: "object" } } } },
            responses: { "201": { description: "made" } },
          },
        },
      },
      components: {
        parameters: { Page: { name: "page", in: "query", schema: { type: "integer" } } },
        requestBodies: {
          Item: {
            required: true,
            content: {
              "application/vnd.api+json": {
                schema: { type: "object", properties: { name: { type: "string" } } },
              },
            },
          },
        },
        responses: {
          Failure: {
            description: "x",
            content: {
              "application/json": {
                schema: { type: "object", properties: { reason: { type: "string" } } },
              },
            },
          },
        },
      },
    });
    expect(output).toContain("/** Replace an item */");
    expect(output).toMatch(/query: \{\s+page: string;\s+\};/);
    expect(output).toMatch(/body: \{\s+name\?: string;\s+\};/);
    expect(output).toMatch(/"default": \{\s+reason\?: string;\s+\};/);
    expect(output).toContain('"200": undefined;');
    expect(output).not.toContain("options:");
    expect(output).not.toContain("multipart");
    expect(output).not.toMatch(/"\/upload"[\s\S]*body/);
  });

  it("rejects a document without paths and an unresolvable reference", () => {
    expect(() => generateApiPaths({})).toThrow(TypeError);
    expect(() =>
      generateApiPaths({
        paths: {
          "/x": { get: { parameters: [{ $ref: "#/components/parameters/Nope" }], responses: {} } },
        },
      }),
    ).toThrow("Cannot resolve");
  });
});
