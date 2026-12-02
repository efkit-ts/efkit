import type { Token } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";
import type { HttpEventContext } from "@effex/http";
import type { HttpRouter } from "effect/http";
import { defineInjection } from "@effex/core/extension";
import { On } from "@effex/events";
import type { YogaAdapter } from "./yoga-adapter.js";

export function yogaHttpHandlers(
  token: Token<YogaAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class YogaHttpHandler {
      constructor(private readonly adapter: YogaAdapter) {}

      handle(context: HttpEventContext) {
        return this.adapter.handle(context.request);
      }
    }
    defineInjection(() => [token])(YogaHttpHandler);
    On(`${method}:${path}`)(YogaHttpHandler);
    return YogaHttpHandler;
  });
}
