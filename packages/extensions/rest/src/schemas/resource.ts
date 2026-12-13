import { Schema } from "effect";

interface ResourceParent {
  readonly schema: Schema.Constraint;
  readonly name: string;
  readonly plural: string;
  readonly idSchema: Schema.Constraint;
  readonly parent: ResourceParent | undefined;
}

export interface ResourceDefinition<
  S extends Schema.Constraint = Schema.Constraint,
  N extends string = string,
  I extends Schema.Constraint = Schema.Constraint,
  P extends ResourceParent | undefined = ResourceParent | undefined,
> extends ResourceParent {
  readonly schema: S;
  readonly name: N;
  readonly idSchema: I;
  readonly parent: P;
}

export interface ResourceOptions<
  N extends string = string,
  I extends Schema.Constraint = Schema.Constraint,
  P extends ResourceParent | undefined = ResourceParent | undefined,
> {
  readonly name: N;
  readonly plural?: string;
  readonly idSchema?: I;
  readonly parent?: P;
}

/** Define a resource's data schema, route names and optional parent. */
export function Resource<S extends Schema.Constraint, const N extends string>(
  schema: S,
  name: N,
): ResourceDefinition<S, N, typeof Schema.String, undefined>;
export function Resource<
  S extends Schema.Constraint,
  const N extends string,
  I extends Schema.Constraint = typeof Schema.String,
  P extends ResourceParent | undefined = undefined,
>(schema: S, options: ResourceOptions<N, I, P>): ResourceDefinition<S, N, I, P>;
export function Resource(schema: Schema.Constraint, nameOrOptions: string | ResourceOptions) {
  const options = typeof nameOrOptions === "string" ? { name: nameOrOptions } : nameOrOptions;
  const { name, plural = name, idSchema = Schema.String, parent } = options;
  if (
    typeof name !== "string" ||
    typeof plural !== "string" ||
    !/^[A-Za-z0-9_]+$/u.test(name) ||
    !/^[A-Za-z0-9_-]+$/u.test(plural)
  ) {
    throw new TypeError("Resource names must be nonempty route segments with identifier IDs");
  }
  const names = new Set([name]);
  for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
    if (names.has(ancestor.name)) {
      throw new TypeError(`Duplicate resource path parameter: ${ancestor.name}_id`);
    }
    names.add(ancestor.name);
  }
  return Object.freeze({ schema, name, plural, idSchema, parent });
}
