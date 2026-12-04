import type { Class, InvocationResult } from "@efkit/core/contracts";
import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import type { QueryOptions } from "../types/graphql.js";
import { GraphqlOperation } from "./graphql-operation.js";
import { Response } from "./response.js";

export function Query<const S extends Schema.Constraint>(output: S, options: QueryOptions = {}) {
  const response = Response(output);
  return (
    target: Class & {
      readonly prototype: { readonly handle: (...args: never[]) => InvocationResult<S["Type"]> };
    },
  ): void => {
    const name =
      options.name ?? target.name.replace(/(?:Resolver|Handler|Processor|Controller)$/, "");
    applyDecorators(GraphqlOperation({ kind: "query", name }), response)(target);
  };
}
