import type { Token } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type { HttpRouter } from "effect/http";
import { methodDependency } from "@effex/core/extension";
import { On } from "@effex/events";
import type { TrpcAdapter } from "./trpc-adapter.js";

export function trpcHttpHandlers(
  token: Token<TrpcAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class TrpcHttpHandler {
      handle(context: HttpEventContext) {
        return readAdapter(this).handle(context.request);
      }
    }
    const readAdapter = methodDependency(
      Object.getOwnPropertyDescriptor(TrpcHttpHandler.prototype, "handle")!.value,
      token,
    );
    On(`${method}:${path}`)(TrpcHttpHandler);
    return TrpcHttpHandler;
  });
}
