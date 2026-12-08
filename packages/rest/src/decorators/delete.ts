import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resource } from "./resource.js";

export function Delete(definition: ResourceDefinition, options?: ResourceOptions) {
  return resource("delete", definition, options);
}
