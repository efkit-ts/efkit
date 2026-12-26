import type * as Effect from "effect/Effect";
import type * as HttpServerRequest from "effect/http/HttpServerRequest";

export abstract class BodyParser {
  abstract parse(request: HttpServerRequest.HttpServerRequest): Effect.Effect<unknown, unknown>;
}
