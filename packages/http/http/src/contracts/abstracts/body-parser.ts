import type { Effect } from "effect";
import type { HttpServerRequest } from "effect/http";

export abstract class BodyParser {
  abstract parse(request: HttpServerRequest.HttpServerRequest): Effect.Effect<unknown, unknown>;
}
