import { On } from "@efkit/event-bus";
import { Effect } from "effect";
import { HttpClient } from "effect/http";
import type { HttpCallContext } from "../types/http-internal.js";

/** The hidden handler that executes one request with the client's Effect HttpClient service. */
@On("http-api:request")
export class UiHttpHandler {
  handle(context: HttpCallContext) {
    return Effect.gen(function* () {
      const client = yield* Effect.service(HttpClient.HttpClient);
      return yield* client.execute(context.request);
    });
  }
}
