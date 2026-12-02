import { createToken } from "@effex/core/extension";
import type { GraphqlOperationOptions } from "../types/graphql.js";

export const graphqlDeclaration = createToken<GraphqlOperationOptions>("graphql:operation");
