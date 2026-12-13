import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { schemaToProtobuf } from "../src/events/grpc/schema-to-protobuf.js";

describe("schemaToProtobuf", () => {
  it("maps struct schemas to scalar protobuf fields in declaration order", () => {
    const model = Schema.Struct({
      id: Schema.String,
      score: Schema.Number,
      active: Schema.Boolean,
      blob: Schema.Uint8Array,
      tags: Schema.Array(Schema.String),
    });
    expect(schemaToProtobuf(model, { name: "Item" })).toEqual({
      name: "Item",
      fields: {
        id: { number: 1, type: "string" },
        score: { number: 2, type: "double" },
        active: { number: 3, type: "bool" },
        blob: { number: 4, type: "bytes" },
        tags: { number: 5, type: "string", repeated: true },
      },
    });
  });

  it("rejects nested structures", () => {
    const nested = Schema.Struct({ inner: Schema.Struct({ id: Schema.String }) });
    expect(() => schemaToProtobuf(nested, { name: "Nested" })).toThrow(
      "schemaToProtobuf: unsupported field kind",
    );
  });
});
