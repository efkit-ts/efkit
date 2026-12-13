import { expect, it } from "vitest";
import { mergeSpecs } from "../src/lib/merge-specs.js";

it("recursively merges objects but replaces arrays, operations and colliding definitions", () => {
  const base = {
    openapi: "3.0.0",
    tags: ["old", "remove"],
    info: { title: "old", version: "old", description: "keep" },
    paths: { "/users": { get: { obsolete: true }, put: { summary: "keep" } } },
    operations: { read: { obsolete: true } },
    components: {
      schemas: { User: { description: "old" }, Alias: { $ref: "#/components/schemas/User" } },
    },
  };
  const generated = {
    openapi: "3.1.0",
    tags: ["new"],
    info: { title: "new", version: "1" },
    paths: { "/users": { get: { summary: "new" } } },
    operations: { read: { action: "receive" } },
    components: { schemas: { User: { type: "object" } } },
  };
  const inputs = JSON.stringify([base, generated]);
  expect(mergeSpecs("openapi", generated, base)).toEqual({
    ...generated,
    info: { title: "new", version: "1", description: "keep" },
    paths: { "/users": { get: { summary: "new" }, put: { summary: "keep" } } },
    components: {
      schemas: { User: { type: "object" }, Alias: { $ref: "#/components/schemas/User" } },
    },
  });

  expect(JSON.stringify([base, generated])).toBe(inputs);
});

it("replaces colliding references instead of merging them into inline definitions", () => {
  const reference = { $ref: "#/components/messages/Old" };
  const inline = { name: "created", payload: { type: "object" } };
  const base = { channels: { orders: { messages: { A: reference, B: inline, C: reference } } } };
  const generated = { channels: { orders: { messages: { A: inline, B: reference } } } };
  expect(mergeSpecs("asyncapi", generated, base)).toEqual({
    channels: { orders: { messages: { A: inline, B: reference, C: reference } } },
  });
});
