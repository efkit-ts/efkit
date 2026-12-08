import { SetMetadata, applyDecorators } from "@efkit/core/extension";
import { On } from "@efkit/events";
import type { GraphqlOperationOptions } from "../types/graphql.js";
import { graphqlDeclaration } from "../metadata/declarations.js";

export function GraphqlOperation(options: GraphqlOperationOptions) {
  if (
    !options ||
    (options.kind !== "query" && options.kind !== "mutation" && options.kind !== "subscription") ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(options.name) ||
    options.name.startsWith("__")
  ) {
    throw new TypeError("Invalid GraphQL operation declaration");
  }
  return applyDecorators(
    On(`graphql:${options.kind}.${options.name}`),
    SetMetadata(graphqlDeclaration, Object.freeze({ ...options })),
  );
}
