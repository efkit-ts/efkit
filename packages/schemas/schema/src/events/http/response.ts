import type { Class } from "@efkit/core/contracts";
import type { ComposedDecorator } from "@efkit/core/extension";
import type { HandlerClass } from "@efkit/events";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import * as Schema from "effect/Schema";
import type { HttpResponseOptions } from "../../types/http-response.js";
import { BaseResponse } from "../../payload/base-response.js";
import { HttpResponseSerializationMiddleware } from "./response-serialization-middleware.js";

const serializationId = "efkit.http.response-serialization";

function isHandler(target: Class): boolean {
  return typeof target.prototype?.handle === "function";
}

/**
 * `@Response(Model, { status, contentType })` — the handler's result is
 * validated against `Model` and written as JSON with the status, or written as
 * it is when the content type is not JSON. Native `HttpServerResponse` results
 * pass through untouched. On a module, it declares the response that a
 * capability's generated handler applies.
 */
export function Response(
  model: Schema.Constraint,
  options?: HttpResponseOptions,
): ComposedDecorator {
  if (!Schema.isSchema(model)) {
    throw new TypeError("Response model must be an Effect schema");
  }
  const { status, contentType } = options ?? {};
  if (status !== undefined && (!Number.isInteger(status) || status < 100 || status > 599)) {
    throw new TypeError("Response status must be an HTTP status code");
  }
  if (contentType !== undefined && (typeof contentType !== "string" || contentType.trim() === "")) {
    throw new TypeError("Response content type must be a non-empty media type");
  }
  return applyDecorators(
    BaseResponse({
      model,
      status: status ?? 200,
      ...(contentType === undefined ? {} : { contentType }),
    }),
    (target: Class) => {
      // A module carries the declaration for a capability to apply; it has no
      // handler method to attach the serialization to.
      if (isHandler(target)) {
        UseMiddleware(
          HttpResponseSerializationMiddleware,
          { model, status: status ?? 200, contentType: contentType ?? "application/json" },
          { id: serializationId },
        )(target as HandlerClass);
      }
    },
  );
}
