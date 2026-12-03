import type { Token } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type { HttpRouter } from "effect/http";
import { methodDependency } from "@effex/core/extension";
import { On } from "@effex/events";
import type { ApolloAdapter } from "./apollo-adapter.js";

export function apolloHttpHandlers(
  token: Token<ApolloAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class ApolloHttpHandler {
      handle(context: HttpEventContext) {
        return readAdapter(this).handle(context.request);
      }
    }
    const readAdapter = methodDependency(
      Object.getOwnPropertyDescriptor(ApolloHttpHandler.prototype, "handle")!.value,
      token,
    );
    On(`${method}:${path}`)(ApolloHttpHandler);
    return ApolloHttpHandler;
  });
}
