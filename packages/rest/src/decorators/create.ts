import type { HttpBodySchema } from "@efkit/http";
import type { Schema } from "effect";
import type { ResourceDefinition, RestActionOptions } from "../types/resource.js";
import { restAction } from "./rest-action.js";

export function Create(
  resource: ResourceDefinition,
  body: Schema.Constraint | HttpBodySchema,
  options?: RestActionOptions,
) {
  return restAction("POST", resource, false, { body }, options);
}
