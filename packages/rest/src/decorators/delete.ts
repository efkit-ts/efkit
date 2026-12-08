import type { ResourceDefinition, RestActionOptions } from "../types/resource.js";
import { restAction } from "./rest-action.js";

export function Delete(resource: ResourceDefinition, options?: RestActionOptions) {
  return restAction("DELETE", resource, true, {}, options);
}
