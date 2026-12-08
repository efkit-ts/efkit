import type { Schema } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import type { HttpResponseResult } from "./response-serialization-middleware.js";
import { BaseResponse } from "../../payload/base-response.js";
import { HttpResponseSerializationMiddleware } from "./response-serialization-middleware.js";

/**
 * `@Response(status, Model)` — handlers return the Model's plain data; the
 * middleware validates, serializes it as JSON and sets the status. Native
 * HttpServerResponse results pass through untouched.
 * A result codec may encode an intermediate value when a response hook
 * produces a different shape from the documented wire model.
 */
export function Response(status: number, model: Schema.Constraint, result?: HttpResponseResult) {
  return applyDecorators(
    BaseResponse(status, model),
    UseMiddleware(
      HttpResponseSerializationMiddleware,
      { status, model, result },
      { id: "efkit.http.response-serialization" },
    ),
  );
}
