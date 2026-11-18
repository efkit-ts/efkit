import { metadata } from "@effex/core/extension";
import { Effect, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { Model, Operation, Response, decode, schemaMetadata, toJsonSchema } from "../src/index.js";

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

  it("exposes operation overrides and response models through core metadata without bootstrapping", () => {
    class User extends Model<User>("DocumentedUser")({ name: Schema.String }) {}
    @Operation({
      operationId: "getUser",
      summary: "Find a user",
      tags: ["users"],
      security: [{ bearerAuth: [] }],
      "x-owner": "users",
    })
    @Response(200, { model: User, description: "The user" })
    @Response(404, { description: "User not found" })
    class Handler {}

    const reader = metadata.snapshot();
    expect(reader.get(schemaMetadata.operation, Handler)).toMatchObject({
      operationId: "getUser",
      security: [{ bearerAuth: [] }],
      "x-owner": "users",
    });
    expect(reader.get(schemaMetadata.responses, Handler)).toEqual([
      { status: 200, model: User, description: "The user", contentType: "application/json" },
      { status: 404, description: "User not found" },
    ]);
    expect(() => Response(200, { description: "Duplicate" })(Handler)).toThrow(
      "Response already declared",
    );
    expect(() => Operation({ summary: "Duplicate" })(Handler)).toThrow("Metadata already defined");
    expect(() => Response(99, { description: "Invalid" })).toThrow("Response status");
  });
});
