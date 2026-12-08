import type { ResourceDefinition } from "../schemas/resource.js";
import type { RestActionOptions } from "./action.js";
import { action } from "./action.js";

export function Delete(resource: ResourceDefinition, options?: RestActionOptions) {
  return action(resource, { ...options, method: "DELETE", status: 204 });
}
