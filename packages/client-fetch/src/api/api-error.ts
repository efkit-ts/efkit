import type { HttpClientResponse } from "effect/http";
import { Data } from "effect";

/** A response outside 2xx. `body` is the parsed JSON body, if there was one. */
export class ApiError extends Data.TaggedError("ApiError")<{
  readonly status: number;
  readonly body: unknown;
  readonly response: HttpClientResponse.HttpClientResponse;
}> {}
