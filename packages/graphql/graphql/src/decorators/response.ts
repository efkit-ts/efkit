import type { Schema as SchemaType } from "effect";
import { BaseResponse } from "@efkit/schema";
import { Schema } from "effect";

export function Response(model: SchemaType.Constraint) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("GraphQL response must be an Effect schema");
  }
  return BaseResponse({ model });
}
