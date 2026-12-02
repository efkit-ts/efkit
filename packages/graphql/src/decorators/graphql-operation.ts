import { SetMetadata, applyDecorators } from "@effex/core/extension";
import { On } from "@effex/events";
import type { GraphqlOperationOptions } from "../types/graphql.js";
import { graphqlDeclaration } from "../metadata/declarations.js";

export function GraphqlOperation(options: GraphqlOperationOptions) {
  if (
    !options ||
    (options.kind !== "query" && options.kind !== "mutation") ||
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
