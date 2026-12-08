import type { HttpPayloadOptions } from "@efkit/http";
import type { ResourceDefinition, RestActionOptions } from "../types/resource.js";
import { restAction } from "./rest-action.js";

export function ReadMany(
  resource: ResourceDefinition,
  query?: HttpPayloadOptions["query"],
  options?: RestActionOptions,
) {
  return restAction("GET", resource, false, query ? { query } : {}, options);
}
