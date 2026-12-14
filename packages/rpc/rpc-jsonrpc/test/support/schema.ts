import { documentation, SetMetadata } from "@efkit/core";
import { Schema } from "effect";

/** `@Payload`, `@Response` and `@Operation` as `@efkit/schema` declares them, without a test-only dependency on it. */
export const schema = {
  Payload: (model: Schema.Constraint) => SetMetadata(documentation.payload, model),
  Response: (model: Schema.Constraint) =>
    SetMetadata(documentation.responses, [Object.freeze({ model })]),
  Operation: (options: Record<string, unknown>) =>
    SetMetadata(documentation.operation, Object.freeze(options)),
};
