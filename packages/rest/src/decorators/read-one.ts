import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resource } from "./resource.js";

export function ReadOne(definition: ResourceDefinition, options?: ResourceOptions) {
  return resource("readOne", definition, options);
}
