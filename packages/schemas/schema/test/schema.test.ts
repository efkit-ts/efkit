import { metadata } from "@efkit/core/extension";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  BasePayload,
  BaseResponse,
  Model,
  Operation,
  decode,
  schemaMetadata,
  toJsonSchema,
} from "../src/index.js";

describe("schema models and documentation", () => {
  it("derives decoded instances and referenced JSON schemas from annotated native models", async () => {
    class Address extends Model<Address>("Address")({
      city: Schema.String.annotate({ description: "City name" }),
    }) {}
    class User extends Model<User>("User")({
      name: Schema.String.check(Schema.isMinLength(1)),
      address: Address,
      nickname: Schema.optionalKey(Schema.String),
    }) {}

    const user = await Effect.runPromise(
      decode(User)({ name: "Ada", address: { city: "London" } }),
    );
    expect(user).toBeInstanceOf(User);
    expect(user.address).toBeInstanceOf(Address);
    const document = toJsonSchema(User);
    expect(document.schema).toEqual({ $ref: "#/$defs/UserEncoded" });
    expect(document.definitions).toMatchObject({
      UserEncoded: {
        properties: { name: { type: "string", minLength: 1 } },
        required: ["name", "address"],
      },
      AddressEncoded: {
        properties: { city: { type: "string", description: "City name" } },
      },
    });
    const failure = await Effect.runPromise(
      decode(User)({ name: "", address: { city: "London" } }).pipe(Effect.result),
    );
    expect(failure._tag).toBe("Failure");
    if (failure._tag === "Failure") {
      expect(Schema.isSchemaError(failure.failure)).toBe(true);
    }
  });

  it("exports encoded and type-side transformations without canonicalizing optional keys to null", () => {
    const schema = Schema.Struct({
      count: Schema.FiniteFromString,
      label: Schema.optionalKey(Schema.String),
    });
    expect(toJsonSchema(schema).schema).toMatchObject({
      properties: { count: { type: "string" }, label: { type: "string" } },
      required: ["count"],
    });
    expect(toJsonSchema(schema, { side: "type", onExcessProperty: "error" }).schema).toMatchObject({
      properties: { count: { type: "number" } },
      additionalProperties: false,
    });
  });

  it("exposes operation documentation and response models through core metadata without bootstrapping", () => {
    class User extends Model<User>("DocumentedUser")({ name: Schema.String }) {}
    @Operation({
      operationId: "getUser",
      summary: "Find a user",
      description: "Returns the user's public profile.",
      tags: ["users"],
    })
    @BaseResponse({ status: 200, model: User })
    @BaseResponse({ status: 404, model: Schema.String })
    @BasePayload({ body: User })
    class Handler {}

    const reader = metadata.snapshot();
    expect(reader.get(schemaMetadata.operation, Handler)).toEqual({
      operationId: "getUser",
      summary: "Find a user",
      description: "Returns the user's public profile.",
      tags: ["users"],
    });
    expect(reader.get(schemaMetadata.responses, Handler)).toEqual([
      { status: 200, model: User },
      { status: 404, model: Schema.String },
    ]);
    expect(reader.get(schemaMetadata.payload, Handler)).toEqual({ body: User });
    expect(() => BasePayload({ body: Schema.String })(Handler)).toThrow(
      "Handler already has a payload declaration",
    );
    expect(() => BaseResponse({ status: 200, model: User })(Handler)).toThrow(
      "Response already declared",
    );
    expect(() => Operation({ summary: "Duplicate" })(Handler)).toThrow("Metadata already defined");
    expect(() => BaseResponse({ status: 99, model: User })).toThrow("Response status");
  });

  it("supports one protocol-neutral response alongside HTTP responses", () => {
    const message = { name: "Reply", fields: { value: { type: "string", number: 1 } } };
    @BaseResponse({ model: message })
    @BaseResponse({ status: 200, model: Schema.String })
    class Handler {}
    expect(metadata.get(schemaMetadata.responses, Handler)).toEqual([
      { model: message },
      { status: 200, model: Schema.String },
    ]);
    expect(() => BaseResponse({ model: { name: "Other" } })(Handler)).toThrow(
      "Response already declared",
    );
  });

  it("enables lazy JIT compilation for schemas decoded through the package", () => {
    const Fresh = Schema.Struct({
      uniqueJitNumber: Schema.Number,
      uniqueJitLabel: Schema.String,
    });
    const parse = decode(Fresh);
    const OriginalFunction = globalThis.Function;
    let constructed = 0;
    globalThis.Function = new Proxy(OriginalFunction, {
      apply(target, thisArg, args) {
        constructed++;
        return Reflect.apply(target, thisArg, args);
      },
    });
    try {
      expect(Effect.runSync(parse({ uniqueJitNumber: 1, uniqueJitLabel: "ok" }))).toEqual({
        uniqueJitNumber: 1,
        uniqueJitLabel: "ok",
      });
    } finally {
      globalThis.Function = OriginalFunction;
    }
    expect(constructed).toBeGreaterThan(0);
  });
});
