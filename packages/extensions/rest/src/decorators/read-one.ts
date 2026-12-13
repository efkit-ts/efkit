import type { ResourceDefinition } from "../schemas/resource.js";
import type { RestActionOptions } from "./action.js";
import { action } from "./action.js";

export function ReadOne(resource: ResourceDefinition, options?: RestActionOptions) {
  return action(resource, { ...options, method: "GET", status: 200 });
}
