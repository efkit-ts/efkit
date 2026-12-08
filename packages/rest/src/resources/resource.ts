import { Schema } from "effect";
import type { ResourceOptions } from "../types/resource.js";

type Definition<N, S, I, P> = {
  readonly name: N;
  readonly plural: string;
  readonly schema: S;
  readonly idSchema: I;
  readonly parent: P;
};

const segment = /^[A-Za-z0-9_~-][A-Za-z0-9_.~-]*$/;

export function Resource<const S extends Schema.Constraint, const N extends string>(
  schema: S,
  name: N,
): Definition<N, S, typeof Schema.String, undefined>;
export function Resource<const S extends Schema.Constraint, const O extends ResourceOptions>(
  schema: S,
  options: O,
): Definition<
  O["name"],
  S,
  "idSchema" extends keyof O
    ?
        | Exclude<O["idSchema"], undefined>
        | (undefined extends O["idSchema"] ? typeof Schema.String : never)
    : typeof Schema.String,
  "parent" extends keyof O ? O["parent"] : undefined
>;
export function Resource(schema: Schema.Constraint, input: string | ResourceOptions) {
  const {
    name,
    plural = name,
    idSchema = Schema.String,
    parent,
  } = typeof input === "string" ? { name: input } : input;
  if (
    typeof name !== "string" ||
    !/^\w+$/.test(name) ||
    typeof plural !== "string" ||
    !segment.test(plural)
  ) {
    throw new TypeError(
      "Resource name must be an HTTP parameter identifier and plural a static URL segment",
    );
  }
  return Object.freeze({ name, plural, schema, idSchema, parent });
}
