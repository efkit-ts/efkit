import { expect, it } from "vitest";
import { mergeSpecs } from "../src/document/merge-specs.js";

it("preserves base-only fields and replaces conflicting definitions without mutating inputs", () => {
  const base = {
    info: { title: "Base", version: "0.1.0", description: "Base description" },
    servers: [{ url: "https://base.example.test" }],
    tags: ["old", "extra"],
    "x-extra": { nested: { source: "base", number: 1 }, scalar: "old" },
    paths: {
      "/users": {
        get: { summary: "Outdated", responses: { 404: {} } },
        post: { summary: "Base-only operation" },
      },
    },
    operations: { receive: { action: "send", summary: "Outdated" } },
    channels: { users: { messages: { created: { $ref: "#/components/messages/Old" } } } },
    components: {
      schemas: {
        User: { type: "integer", minimum: 1 },
        Address: { $ref: "#/components/schemas/User" },
      },
    },
  };
  const generated = {
    info: { title: "Generated", version: "1.0.0" },
    tags: ["new"],
    "x-extra": { nested: { number: 2 }, scalar: 3 },
    paths: {
      "/users": { get: { operationId: "Users", responses: { 200: {} } } },
    },
    operations: { receive: { action: "receive" } },
    channels: {
      users: { messages: { created: { name: "created", payload: { type: "object" } } } },
    },
    components: { schemas: { User: { type: "string" } } },
  };
  const before = structuredClone({ base, generated });
  expect(mergeSpecs(base, generated)).toEqual({
    info: { ...generated.info, description: base.info.description },
    servers: base.servers,
    tags: ["new"],
    "x-extra": { nested: { source: "base", number: 2 }, scalar: 3 },
    paths: { "/users": { ...generated.paths["/users"], post: base.paths["/users"].post } },
    operations: generated.operations,
    channels: generated.channels,
    components: {
      schemas: { ...generated.components.schemas, Address: base.components.schemas.Address },
    },
  });
  expect({ base, generated }).toEqual(before);
});
