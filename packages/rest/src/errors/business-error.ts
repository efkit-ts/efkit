import { Effect } from "effect";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";
import { businessResponseMarker } from "../middleware/business-response-marker.js";

export class BusinessError extends Error implements HttpServerRespondable.Respondable {
  readonly name = "BusinessError";

  constructor(
    readonly code: string,
    readonly details?: string,
  ) {
    super(code);
  }

  readonly [HttpServerRespondable.symbol] = () =>
    Effect.sync(() => {
      const response = HttpServerResponse.text("", { status: 500 });
      Object.defineProperty(response.body, businessResponseMarker, {
        value: { code: this.code, details: this.details },
      });
      return response;
    });
}
