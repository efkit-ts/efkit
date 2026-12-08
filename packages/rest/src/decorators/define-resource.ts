import { Schema } from "effect";
import type { ResourceDefinition, ResourceNode } from "../types/rest.js";

export function Resource<
  M extends Schema.Constraint,
  const N extends string,
  I extends Schema.Constraint = typeof Schema.String,
  P extends ResourceDefinition | undefined = undefined,
>(
  model: M,
  name: N | { readonly name: N; readonly plural?: string; readonly id?: I; readonly parent?: P },
): ResourceDefinition<M, N, I, P> {
  if (!Schema.isSchema(model)) {
    throw new TypeError("REST resource requires an Effect schema");
  }
  const options = typeof name === "string" ? { name } : name;
  if (
    !options ||
    !/^[A-Za-z][A-Za-z0-9_]*$/.test(options.name) ||
    !/^[A-Za-z][A-Za-z0-9_-]*$/.test(options.plural ?? options.name)
  ) {
    throw new TypeError("Invalid REST resource name");
  }
  if (options.id !== undefined && !Schema.isSchema(options.id)) {
    throw new TypeError("REST id must be an Effect schema");
  }
  const names = new Set<string>([options.name]);
  let parent: ResourceNode | undefined = options.parent;
  while (parent) {
    if (names.has(parent.name)) {
      throw new TypeError(`Conflicting REST parameter: ${parent.name}_id`);
    }
    names.add(parent.name);
    if (names.size > 16) {
      throw new TypeError("Invalid resource parent chain");
    }
    parent = parent.parent;
  }
  return Object.freeze({
    model,
    name: options.name,
    plural: options.plural ?? options.name,
    id: options.id ?? Schema.String,
    parent: options.parent,
  }) as ResourceDefinition<M, N, I, P>;
}
