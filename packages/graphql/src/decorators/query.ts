import type { Class, InvocationResult } from "@effex/core/contracts";
import type { Schema } from "effect";
import { applyDecorators } from "@effex/core/extension";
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
