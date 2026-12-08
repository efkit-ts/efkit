import { Schema } from "effect";

export function resourceBody(body: Schema.Constraint) {
  if (!Schema.isSchema(body)) {
    throw new TypeError("REST body must be an Effect schema");
  }
  return body;
}
