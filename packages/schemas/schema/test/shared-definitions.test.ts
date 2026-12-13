import { JsonSchema, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { toJsonSchemas } from "../src/index.js";

describe("multi-root schema declarations", () => {
  it("retains shared named definitions and rewrites their references for exported protocol documents", () => {
    const Name = Schema.Struct({ name: Schema.String }).annotate({ identifier: "Name" });
    const document = JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([Name, Name]));
    expect(document.schemas).toEqual([
      { $ref: "#/components/schemas/Name" },
      { $ref: "#/components/schemas/Name" },
    ]);
    expect(document.definitions).toEqual({
      Name: {
        type: "object",
        properties: { name: { type: "string" } },
        required: ["name"],
        additionalProperties: true,
      },
    });
  });
});
