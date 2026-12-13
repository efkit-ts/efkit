import { On } from "@efkit/events";
import type { GraphqlOperationOptions } from "../types/graphql.js";

/** Declare the `graphql:<kind>.<name>` event of a query, mutation or subscription. */
export function GraphqlOperation(options: GraphqlOperationOptions) {
  if (
    !options ||
    (options.kind !== "query" && options.kind !== "mutation" && options.kind !== "subscription") ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(options.name) ||
    options.name.startsWith("__")
  ) {
    throw new TypeError("Invalid GraphQL operation declaration");
  }
  return On(`graphql:${options.kind}.${options.name}`);
}
