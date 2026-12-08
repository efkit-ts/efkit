import { Effect } from "effect";
import { HttpServerRespondable, HttpServerResponse } from "effect/http";

export class InvalidInput extends Error implements HttpServerRespondable.Respondable {
  constructor(readonly cause: unknown) {
    super("Invalid REST input");
  }

  readonly [HttpServerRespondable.symbol] = () =>
    Effect.succeed(HttpServerResponse.empty({ status: 400 }));
}
