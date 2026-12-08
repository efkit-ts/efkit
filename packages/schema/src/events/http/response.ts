import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { Schema } from "effect";
import { BaseResponse } from "../../payload/base-response.js";
import { HttpResponseSerializationMiddleware } from "./response-serialization-middleware.js";

export interface HttpResponseOptions {
  /** A separate result-stage model when response middleware builds the documented wire shape. */
  readonly result?: Schema.Constraint;
}

/**
 * `@Response(status, Model)` — handlers return the Model's plain data; the
 * middleware validates, serializes it as JSON and sets the status. Native
 * HttpServerResponse results pass through untouched.
 */
export function Response(status: number, model: Schema.Constraint, options?: HttpResponseOptions) {
  return applyDecorators(
    BaseResponse(status, model),
    UseMiddleware(
      HttpResponseSerializationMiddleware,
      { status, model: options?.result ?? model, capture: options?.result !== undefined },
      { id: "efkit.http.response-serialization" },
    ),
  );
}
