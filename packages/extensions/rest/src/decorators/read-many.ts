import type * as Schema from "effect/Schema";
import type { ResourceDefinition } from "../schemas/resource.js";
import type { RestActionOptions } from "./action.js";
import { action } from "./action.js";

export function ReadMany(
  resource: ResourceDefinition,
  query?: Schema.Constraint,
  options?: RestActionOptions,
) {
  return action(resource, {
    ...options,
    method: "GET",
    status: 200,
    collection: true,
    ...(query === undefined ? {} : { query }),
  });
}
