import type * as Schema from "effect/Schema";
import type { ResourceDefinition } from "../schemas/resource.js";
import type { RestActionOptions } from "./action.js";
import { action } from "./action.js";

export function Update(
  resource: ResourceDefinition,
  body: Schema.Constraint,
  options?: RestActionOptions,
) {
  return action(resource, { ...options, method: "PUT", status: 200, body });
}
