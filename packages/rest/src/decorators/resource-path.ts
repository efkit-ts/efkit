import { Schema } from "effect";
import type { ResourceDefinition } from "../types/rest.js";

export function resourcePath(resource: ResourceDefinition, individual: boolean) {
  const chain: ResourceDefinition[] = [];
  const seen = new Set<ResourceDefinition>();
  let current: ResourceDefinition | undefined = resource;
  while (current !== undefined) {
    if (seen.has(current) || chain.length >= 16) {
      throw new TypeError("Invalid resource parent chain");
    }
    seen.add(current);
    chain.unshift(current);
    current = current.parent;
  }
  const fields: Record<string, Schema.Constraint> = {};
  const pieces: string[] = [];
  for (const [index, node] of chain.entries()) {
    const last = index === chain.length - 1;
    const parameter = `${node.name}_id`;
    pieces.push(last && individual ? node.name : node.plural);
    if (!last || individual) {
      if (Object.hasOwn(fields, parameter)) {
        throw new TypeError(`Conflicting REST parameter: ${parameter}`);
      }
      fields[parameter] = node.id;
      pieces.push(`:${parameter}`);
    }
  }
  return { path: `/${pieces.join("/")}` as `/${string}`, schema: Schema.Struct(fields) };
}
