import type { Class, InvocationResult } from "@efkit/core/contracts";
import type { Schema, Stream } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import type { SubscriptionOptions } from "../types/graphql.js";
import { GraphqlOperation } from "./graphql-operation.js";
import { Response } from "./response.js";

export function Subscription<const S extends Schema.Constraint>(
  output: S,
  options: SubscriptionOptions = {},
) {
  const response = Response(output);
  return (
    target: Class & {
      readonly prototype: {
        readonly handle: (...args: never[]) => InvocationResult<Stream.Stream<S["Type"], unknown>>;
      };
    },
  ): void => {
    const name =
      options.name ?? target.name.replace(/(?:Resolver|Handler|Processor|Controller)$/, "");
    applyDecorators(GraphqlOperation({ kind: "subscription", name }), response)(target);
  };
}
