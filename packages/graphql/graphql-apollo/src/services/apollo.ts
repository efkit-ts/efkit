import type { Token } from "@efkit/core/contracts";
import type { GraphqlSchemaOptions } from "@efkit/graphql";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import type { HttpRouter } from "effect/http";
import { createToken } from "@efkit/core/extension";
import { UseHttp } from "@efkit/http";
import { isSchema } from "graphql";
import { ApolloAdapter } from "./apollo-adapter.js";
import { apolloHttpHandlers } from "./apollo-http-handlers.js";

export type ApolloOptions = GraphqlSchemaOptions;

export function apollo(
  options: ApolloOptions,
  token: Token<ApolloAdapter> = createToken<ApolloAdapter>("graphql/apollo"),
): RpcAdapterDefinition<ApolloAdapter> {
  const { schema, path, replaceResolvers } = options;
  if ("connection" in options || "port" in options) {
    throw new TypeError("Apollo uses the application's HTTP server, not a separate connection");
  }
  if (schema !== undefined && !isSchema(schema)) {
    throw new TypeError("apollo schema must be a GraphQL schema");
  }
  if (path !== undefined && (!path.startsWith("/") || /[?#\s]/.test(path))) {
    throw new TypeError("GraphQL path must be an absolute path without a query or fragment");
  }
  return {
    token,
    protocol: "graphql",
    settings: {
      ...(schema === undefined ? {} : { schema }),
      ...(replaceResolvers === undefined ? {} : { replaceResolvers }),
    },
    provider: {
      token,
      use: class extends ApolloAdapter {
        constructor() {
          super(options);
        }
      },
    },
    mount: () =>
      UseHttp({
        handlers: apolloHttpHandlers(token, (path ?? "/graphql") as HttpRouter.PathInput),
      }),
  };
}
