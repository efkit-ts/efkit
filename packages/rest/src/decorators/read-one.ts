import type { ResourceDefinition, RestActionOptions } from "../types/resource.js";
import { restAction } from "./rest-action.js";

export function ReadOne(resource: ResourceDefinition, options?: RestActionOptions) {
  return restAction("GET", resource, true, {}, options);
}
