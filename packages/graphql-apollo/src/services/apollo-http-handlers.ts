import type { Token } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type { HttpRouter } from "effect/http";
import { defineInjection } from "@effex/core/extension";
import { On } from "@effex/events";
import type { ApolloAdapter } from "./apollo-adapter.js";

export function apolloHttpHandlers(
  token: Token<ApolloAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class ApolloHttpHandler {
      constructor(private readonly adapter: ApolloAdapter) {}

      handle(context: HttpEventContext) {
        return this.adapter.handle(context.request);
      }
    }
    defineInjection(() => [token])(ApolloHttpHandler);
    On(`${method}:${path}`)(ApolloHttpHandler);
    return ApolloHttpHandler;
  });
}
