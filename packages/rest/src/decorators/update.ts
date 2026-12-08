import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resource } from "./resource.js";

export function Update(definition: ResourceDefinition, options?: ResourceOptions) {
  return resource("update", definition, options);
}
