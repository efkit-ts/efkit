import type * as Schema from "effect/Schema";
import type { ResourceDefinition } from "../schemas/resource.js";
import type { RestActionOptions } from "./action.js";
import { action } from "./action.js";

export function Create(
  resource: ResourceDefinition,
  body: Schema.Constraint,
  options?: RestActionOptions,
) {
  return action(resource, { ...options, method: "POST", status: 201, collection: true, body });
}
