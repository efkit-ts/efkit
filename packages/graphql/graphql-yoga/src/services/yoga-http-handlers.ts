import type { Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { HttpRouter } from "effect/http";
import { methodDependency } from "@efkit/core/extension";
import { On } from "@efkit/events";
import type { YogaAdapter } from "./yoga-adapter.js";

export function yogaHttpHandlers(
  token: Token<YogaAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class YogaHttpHandler {
      handle(context: HttpEventContext) {
        return readAdapter(this).handle(context.request);
      }
    }
    const readAdapter = methodDependency(
      Object.getOwnPropertyDescriptor(YogaHttpHandler.prototype, "handle")!.value,
      token,
    );
    On(`${method}:${path}`)(YogaHttpHandler);
    return YogaHttpHandler;
  });
}
