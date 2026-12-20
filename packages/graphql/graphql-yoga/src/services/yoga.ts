import type { Token } from "@efkit/core/contracts";
import type { GraphqlSchemaOptions } from "@efkit/graphql";
import type { RpcAdapterDefinition } from "@efkit/rpc";
import type { HttpRouter } from "effect/http";
import { createToken } from "@efkit/core/extension";
import { UseHttp } from "@efkit/http";
import { isSchema } from "graphql";
import { YogaAdapter } from "./yoga-adapter.js";
import { yogaHttpHandlers } from "./yoga-http-handlers.js";

export type YogaOptions = GraphqlSchemaOptions;

export function yoga(
  options: YogaOptions,
  token: Token<YogaAdapter> = createToken<YogaAdapter>("graphql/yoga"),
): RpcAdapterDefinition<YogaAdapter> {
  const { schema, path, replaceResolvers } = options;
  if ("connection" in options || "port" in options) {
    throw new TypeError("Yoga uses the application's HTTP server, not a separate connection");
  }
  if (schema !== undefined && !isSchema(schema)) {
    throw new TypeError("yoga schema must be a GraphQL schema");
  }
  if (path !== undefined && (!path.startsWith("/") || /[?#\s]/.test(path))) {
    throw new TypeError("GraphQL path must be an absolute path without a query or fragment");
  }
  return {
    token,
    protocol: "graphql",
    settings: {
      subscriptions: "sse",
      ...(schema === undefined ? {} : { schema }),
      ...(replaceResolvers === undefined ? {} : { replaceResolvers }),
    },
    provider: {
      token,
      use: class extends YogaAdapter {
        constructor() {
          super(options);
        }
      },
    },
    mount: () =>
      UseHttp({ handlers: yogaHttpHandlers(token, (path ?? "/graphql") as HttpRouter.PathInput) }),
  };
}
