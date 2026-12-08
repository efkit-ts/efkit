import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resource } from "./resource.js";

export function Create(definition: ResourceDefinition, options?: ResourceOptions) {
  return resource("create", definition, options);
}
