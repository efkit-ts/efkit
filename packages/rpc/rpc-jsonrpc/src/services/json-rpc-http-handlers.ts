import type { Token } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { HttpEventContext } from "@efkit/http";
import type { HttpRouter } from "effect/http";
import { methodDependency } from "@efkit/core/extension";
import { On } from "@efkit/events";
import type { JsonRpcAdapter } from "./json-rpc-adapter.js";

export function jsonRpcHttpHandlers(
  token: Token<JsonRpcAdapter>,
  path: HttpRouter.PathInput,
): readonly HandlerClass[] {
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE"].map((method) => {
    class JsonRpcHttpHandler {
      handle(context: HttpEventContext) {
        return readAdapter(this).handle(context.request);
      }
    }
    const readAdapter = methodDependency(
      Object.getOwnPropertyDescriptor(JsonRpcHttpHandler.prototype, "handle")!.value,
      token,
    );
    On(`${method}:${path}`)(JsonRpcHttpHandler);
    return JsonRpcHttpHandler;
  });
}
