import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";

/** The parsed JSON body of a response. */
export function json(response: HttpServerResponse.HttpServerResponse) {
  return Effect.map(
    Effect.promise(() => HttpServerResponse.toWeb(response).text()),
    (text) => JSON.parse(text) as unknown,
  );
}
