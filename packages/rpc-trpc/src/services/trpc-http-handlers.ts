import type { Token } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type { HttpRouter } from "effect/http";
import { defineInjection } from "@effex/core/extension";
import { On } from "@effex/events";
import type { TrpcAdapter } from "./trpc-adapter.js";

export function trpcHttpHandlers(
  token: Token<TrpcAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class TrpcHttpHandler {
      constructor(private readonly adapter: TrpcAdapter) {}

      handle(context: HttpEventContext) {
        return this.adapter.handle(context.request);
      }
    }
    defineInjection(() => [token])(TrpcHttpHandler);
    On(`${method}:${path}`)(TrpcHttpHandler);
    return TrpcHttpHandler;
  });
}
