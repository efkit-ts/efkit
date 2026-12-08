import type { Schema } from "effect";
import type { ResourceDefinition, ResourceOptions } from "../types/rest.js";
import { resource } from "./resource.js";

export function Read(
  definition: ResourceDefinition,
  query?: Schema.Constraint,
  options?: ResourceOptions,
) {
  return resource("read", definition, options, query);
}
